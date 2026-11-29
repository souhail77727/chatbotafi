"""MAJED - the web app. One login, then one menu per role.

Run (from the backend folder):
    python seed.py            first time only: demo accounts + 2 projects
    streamlit run app.py      opens http://localhost:8501

This file only SHOWS data and CALLS workflow.py / auth.py / followup.py. Every rule (role, status,
audit log) is checked there, so even a bug in a page cannot let an agent approve something.
The step 5 pages (deadlines, events, contracts, rules, penalties, legal texts) are in followup_pages.py.
"""
from datetime import timedelta
from pathlib import Path

import streamlit as st
from sqlmodel import Session, col, select

import auth
import engine as deadline_engine
import followup_pages as fp
import workflow as wf
from database import create_db, engine
from models import (AIAnalysis, Alert, Attachment, AuditLog, Decision, DecisionType, Declaration, DeadlineRule,
                    Event, Milestone, MilestoneStatus, Penalty, Priority, Project, Report, Role, Task, TaskStatus,
                    User, ValidationStatus, Verdict, now)
from models import DeclarationStatus as Status
from ui import FILE_TYPES, act, days_text, fmt, name_of, show_flash, table

st.set_page_config(page_title="MAJED", layout="wide")
create_db()

ROLE_LABEL = {Role.SUPER_ADMIN: "Super Admin", Role.ADMIN_DG: "Admin DG", Role.AGENT_AFI: "Agent AFI"}
STATUS_COLOR = {
    Status.SUBMITTED: "blue", Status.UNDER_REVIEW: "violet", Status.NEEDS_MORE_INFORMATION: "orange",
    Status.VERIFIED: "blue", Status.PENDING_SUPER_ADMIN_APPROVAL: "violet", Status.APPROVED: "green",
    Status.REJECTED: "red", Status.PUBLISHED: "gray",
}
VERDICT_LABEL = {Verdict.CONFORM: "Conform", Verdict.NOT_CONFORM: "Not conform",
                 Verdict.INCOMPLETE: "Incomplete (send back)"}
VERDICT_COLOR = {Verdict.CONFORM: "green", Verdict.NOT_CONFORM: "red", Verdict.INCOMPLETE: "orange"}
DECISION_LABEL = {DecisionType.APPROVED: "Approve", DecisionType.REJECTED: "Reject",
                  DecisionType.NEEDS_MORE_INFORMATION: "Ask for more information"}
DECISION_COLOR = {DecisionType.APPROVED: "green", DecisionType.REJECTED: "red",
                  DecisionType.NEEDS_MORE_INFORMATION: "orange"}


# ============================================================
# Small helpers (the shared ones are in ui.py)
# ============================================================
def attach_all(s: Session, user: User, declaration_id: int, files) -> None:
    for f in files or []:
        wf.add_attachment(s, user, declaration_id, f.name, f.getvalue())


def declarations(s: Session, *statuses: Status) -> list[Declaration]:
    query = select(Declaration).where(col(Declaration.status).in_(statuses)).order_by(col(Declaration.id))
    return list(s.exec(query).all())


# ============================================================
# One declaration, everything about it
# ============================================================
def declaration_card(s: Session, d: Declaration, where: str) -> None:
    step = s.get(Milestone, d.milestone_id)
    project = s.get(Project, d.project_id)
    st.markdown(f"**#{d.id} · {project.name} → {step.name}**")
    st.badge(d.status.value, color=STATUS_COLOR[d.status])
    st.caption(f"Deadline {step.deadline:%d/%m/%Y} ({days_text(step.deadline)}) · "
               f"submitted by {name_of(s, d.submitted_by)} on {fmt(d.submitted_at)}")
    st.markdown(d.text.replace("\n", "  \n"))

    files = s.exec(select(Attachment).where(Attachment.declaration_id == d.id)).all()
    if files:
        columns = st.columns(4)
        for i, a in enumerate(files):
            path = Path(a.path)
            if path.exists():
                columns[i % 4].download_button(a.filename, path.read_bytes(), file_name=a.filename,
                                               key=f"{where}_file_{a.id}", icon=":material/attach_file:",
                                               on_click="ignore")

    ai = s.exec(select(AIAnalysis).where(AIAnalysis.declaration_id == d.id)
                .order_by(col(AIAnalysis.id).desc())).first()
    if ai:
        with st.container(border=True):
            st.markdown(f"**AI recommendation** · confidence {ai.confidence:.0%} · "
                        f"a suggestion, not a decision")
            st.write(ai.recommendation)
            for finding in ai.findings:
                st.markdown(f"- {finding}")
            if ai.missing_items:
                st.markdown("**Missing:** " + ", ".join(ai.missing_items))
    elif d.status == Status.UNDER_REVIEW:
        st.caption("AI analysis: not done yet (step 4).")

    for r in s.exec(select(Report).where(Report.declaration_id == d.id).order_by(col(Report.id))).all():
        st.markdown(f"**Report** by {name_of(s, r.author_id)}, {fmt(r.created_at)}: "
                    f":{VERDICT_COLOR[r.verdict]}[**{VERDICT_LABEL[r.verdict]}**]  {r.notes}")
    for dec in s.exec(select(Decision).where(Decision.declaration_id == d.id).order_by(col(Decision.id))).all():
        st.markdown(f"**Decision** by {name_of(s, dec.decided_by)}, {fmt(dec.created_at)}: "
                    f":{DECISION_COLOR[dec.decision]}[**{dec.decision.value}**]  {dec.reason}")

    with st.expander("History"):
        rows = []
        for log in wf.history(s, d.id):
            after = log.after or {}
            rows.append({"time": fmt(log.created_at), "who": name_of(s, log.user_id), "action": log.action,
                         "result": after.get("status") or after.get("reason") or after.get("file", "")})
        table(rows)


# ============================================================
# Agent AFI
# ============================================================
def agent_tasks(s: Session, user: User) -> None:
    tasks = s.exec(select(Task).where(Task.assigned_to == user.id, Task.status != TaskStatus.DONE)
                   .order_by(col(Task.id))).all()
    if not tasks:
        st.info("No task for you right now.")
    for task in tasks:
        d = s.get(Declaration, task.declaration_id)
        with st.container(border=True):
            due = f" · check before {task.due_date:%d/%m/%Y}" if task.due_date else ""
            st.caption(f"Task from {name_of(s, task.assigned_by)} · priority {task.priority.value}{due}")
            if task.context:
                st.info(task.context)
            declaration_card(s, d, "task")
            if "report" in wf.allowed_actions(s, user, d):
                with st.form(f"report_{d.id}"):
                    verdict = st.radio("Your verdict", list(Verdict), format_func=VERDICT_LABEL.get, horizontal=True)
                    notes = st.text_area("Notes (required if not conform or incomplete)")
                    if st.form_submit_button("Send the report", type="primary"):
                        act(lambda: wf.report(s, user, d.id, verdict, notes), f"Report sent for #{d.id}.")


def agent_new(s: Session, user: User) -> None:
    projects = {p.id: p for p in s.exec(select(Project).where(col(Project.active).is_(True))).all()}
    steps = s.exec(select(Milestone).where(Milestone.status == MilestoneStatus.OPEN)
                   .order_by(col(Milestone.project_id), col(Milestone.position))).all()
    labels = {m.id: f"{projects[m.project_id].name} → {m.name}  (deadline {m.deadline:%d/%m/%Y}, "
                    f"{days_text(m.deadline)})" for m in steps if m.project_id in projects}
    if not labels:
        st.info("No open milestone.")
        return
    with st.form("new_declaration", clear_on_submit=True):
        milestone_id = st.selectbox("Which step is done?", list(labels), format_func=labels.get)
        text = st.text_area("What was done? (date, what, who signed)")
        files = st.file_uploader("Proof files (PV, photos, invoices)", type=FILE_TYPES, accept_multiple_files=True)
        if st.form_submit_button("Submit the declaration", type="primary"):
            def steps_to_run():
                d = wf.submit(s, user, milestone_id, text)
                attach_all(s, user, d.id, files)
            act(steps_to_run, f"Declaration submitted with {len(files or [])} file(s).")


def agent_mine(s: Session, user: User) -> None:
    mine = s.exec(select(Declaration).where(Declaration.submitted_by == user.id)
                  .order_by(col(Declaration.id).desc())).all()
    if not mine:
        st.info("You have not submitted anything yet.")
    for d in mine:
        with st.container(border=True):
            declaration_card(s, d, "mine")
            actions = wf.allowed_actions(s, user, d)
            if "resubmit" in actions:
                with st.form(f"resubmit_{d.id}", clear_on_submit=True):
                    extra = st.text_area("What did you add?")
                    files = st.file_uploader("New proof files", type=FILE_TYPES, accept_multiple_files=True)
                    if st.form_submit_button("Send it again", type="primary"):
                        def steps_to_run(d_id=d.id, extra=extra, files=files):
                            wf.resubmit(s, user, d_id, extra)
                            attach_all(s, user, d_id, files)
                        act(steps_to_run, f"Declaration #{d.id} sent again.")
            elif "attach" in actions:
                with st.form(f"attach_{d.id}", clear_on_submit=True):
                    files = st.file_uploader("Add proof files", type=FILE_TYPES, accept_multiple_files=True)
                    if st.form_submit_button("Upload"):
                        act(lambda: attach_all(s, user, d.id, files), f"{len(files or [])} file(s) added to #{d.id}.")


# ============================================================
# Admin DG
# ============================================================
def dg_assign(s: Session, user: User) -> None:
    todo = declarations(s, Status.SUBMITTED)
    if not todo:
        st.info("No new declaration.")
    agents = s.exec(select(User).where(User.role == Role.AGENT_AFI, col(User.active).is_(True))).all()
    for d in todo:
        with st.container(border=True):
            declaration_card(s, d, "assign")
            choices = {a.id: a.full_name for a in agents if a.id != d.submitted_by}
            if not choices:
                st.warning("No other active Agent AFI can check this declaration.")
                continue
            with st.form(f"assign_{d.id}"):
                left, middle, right = st.columns(3)
                agent_id = left.selectbox("Give it to", list(choices), format_func=choices.get)
                priority = middle.selectbox("Priority", list(Priority), index=1, format_func=lambda p: p.value)
                due = right.date_input("Check before", now().date() + timedelta(days=3), format="DD/MM/YYYY")
                context = st.text_input("Instructions for the agent (optional)")
                if st.form_submit_button("Give the task", type="primary"):
                    act(lambda: wf.start_review(s, user, d.id, agent_id, priority, due, context or None),
                        f"Declaration #{d.id} given to {choices[agent_id]}.")


def dg_send_up(s: Session, user: User) -> None:
    todo = declarations(s, Status.VERIFIED)
    if not todo:
        st.info("Nothing checked yet.")
    for d in todo:
        with st.container(border=True):
            declaration_card(s, d, "up")
            if st.button("Send to the Super Admin", key=f"up_{d.id}", type="primary"):
                act(lambda: wf.send_for_approval(s, user, d.id), f"Declaration #{d.id} sent to the Super Admin.")


def dg_follow(s: Session, user: User) -> None:
    rows = []
    for d in declarations(s, Status.SUBMITTED, Status.UNDER_REVIEW, Status.NEEDS_MORE_INFORMATION,
                          Status.VERIFIED, Status.PENDING_SUPER_ADMIN_APPROVAL, Status.APPROVED):
        task = s.exec(select(Task).where(Task.declaration_id == d.id).order_by(col(Task.id).desc())).first()
        step = s.get(Milestone, d.milestone_id)
        rows.append({"#": d.id, "project": s.get(Project, d.project_id).name, "milestone": step.name,
                     "status": d.status.value, "checked by": name_of(s, task.assigned_to) if task else "-",
                     "deadline": f"{step.deadline:%d/%m/%Y} ({days_text(step.deadline)})"})
    table(rows)


def dg_projects(s: Session, user: User) -> None:
    for p in s.exec(select(Project).order_by(col(Project.id))).all():
        with st.container(border=True):
            st.markdown(f"**{p.name}** · {p.company} · {p.type.value.lower()}")
            rows = []
            for m in s.exec(select(Milestone).where(Milestone.project_id == p.id)
                            .order_by(col(Milestone.position))).all():
                alerts = s.exec(select(Alert).where(Alert.milestone_id == m.id, col(Alert.resolved).is_(False))).all()
                rows.append({"#": m.position, "milestone": m.name, "deadline": f"{m.deadline:%d/%m/%Y}",
                             "time": "done" if m.status == MilestoneStatus.DONE else days_text(m.deadline),
                             "status": m.status.value, "open alerts": ", ".join(a.level.value for a in alerts)})
            table(rows)


# ============================================================
# Super Admin
# ============================================================
def sa_decide(s: Session, user: User) -> None:
    todo = declarations(s, Status.PENDING_SUPER_ADMIN_APPROVAL)
    if not todo:
        st.info("Nothing waiting for your decision.")
    for d in todo:
        with st.container(border=True):
            declaration_card(s, d, "decide")
            with st.form(f"decide_{d.id}"):
                decision = st.radio("Your decision", list(DecisionType), format_func=DECISION_LABEL.get,
                                    horizontal=True)
                reason = st.text_area("Reason (required to reject or ask for more)")
                if st.form_submit_button("Confirm the decision", type="primary"):
                    act(lambda: wf.decide(s, user, d.id, decision, reason), f"Decision saved for #{d.id}.")


def sa_publish(s: Session, user: User) -> None:
    todo = declarations(s, Status.APPROVED)
    if not todo:
        st.info("Nothing approved waiting to be published.")
    for d in todo:
        with st.container(border=True):
            declaration_card(s, d, "publish")
            if st.button("Publish: the milestone becomes DONE", key=f"publish_{d.id}", type="primary"):
                act(lambda: wf.publish(s, user, d.id), f"Declaration #{d.id} published, milestone done.")


def sa_audit(s: Session, user: User) -> None:
    only_refused = st.toggle("Only refused attempts")
    query = select(AuditLog).order_by(col(AuditLog.id).desc()).limit(300)
    if only_refused:
        query = query.where(col(AuditLog.action).startswith("refused."))
    rows = []
    for log in s.exec(query).all():
        after = log.after or {}
        rows.append({"time": fmt(log.created_at), "who": name_of(s, log.user_id), "action": log.action,
                     "on": f"{log.entity} {log.entity_id or ''}".strip(),
                     "before": (log.before or {}).get("status", ""),
                     "after / reason": after.get("status") or after.get("reason") or str(after or "")})
    table(rows)


def sa_accounts(s: Session, user: User) -> None:
    people = s.exec(select(User).order_by(col(User.id))).all()
    table([{"username": u.username, "name": u.full_name, "role": ROLE_LABEL[u.role],
            "active": "yes" if u.active else "no"} for u in people])

    left, right = st.columns(2)
    with left.form("new_user", clear_on_submit=True):
        st.markdown("**New account**")
        username = st.text_input("Username")
        full_name = st.text_input("Full name")
        role = st.selectbox("Role", list(Role), index=2, format_func=ROLE_LABEL.get)
        password = st.text_input("Password (8+ characters)", type="password")
        if st.form_submit_button("Create the account", type="primary"):
            act(lambda: auth.create_user(s, user, username, full_name, password, role), f"Account '{username}' created.")

    others = {u.id: f"{u.full_name} ({u.username}) - {'active' if u.active else 'disabled'}"
              for u in people if u.id != user.id}
    if not others:
        return
    with right.form("toggle_user"):
        st.markdown("**Disable / enable an account**")
        target = st.selectbox("Account", list(others), format_func=others.get)
        if st.form_submit_button("Switch active / disabled"):
            target_user = s.get(User, target)
            act(lambda: auth.set_active(s, user, target, not target_user.active), "Account updated.")


# ============================================================
# Login, menu, page
# ============================================================
PAGES = {
    Role.AGENT_AFI: {"My tasks": agent_tasks, "New declaration": agent_new, "My declarations": agent_mine,
                     "Record an event": fp.record_event_page, "Contracts": fp.contracts_page},
    Role.ADMIN_DG: {"Deadlines": fp.deadlines_page, "Events to validate": fp.validate_events_page,
                    "Contracts": fp.contracts_page, "Record an event": fp.record_event_page,
                    "To assign": dg_assign, "To send up": dg_send_up, "In progress": dg_follow,
                    "Projects": dg_projects},
    Role.SUPER_ADMIN: {"To decide": sa_decide, "To publish": sa_publish, "Rules": fp.rules_page,
                       "Penalties": fp.penalties_page, "Deadlines": fp.deadlines_page,
                       "Legal texts": fp.legal_texts_page, "Contracts": fp.contracts_page,
                       "Audit log": sa_audit, "Accounts": sa_accounts},
}


def waiting_counts(s: Session, user: User) -> str:
    """One line at the top: what is waiting for this user."""
    if user.role == Role.AGENT_AFI:
        n = len(s.exec(select(Task).where(Task.assigned_to == user.id, Task.status != TaskStatus.DONE)).all())
        back = len(s.exec(select(Declaration).where(Declaration.submitted_by == user.id,
                                                    Declaration.status == Status.NEEDS_MORE_INFORMATION)).all())
        return f"{n} task(s) to check · {back} declaration(s) sent back to you"
    if user.role == Role.ADMIN_DG:
        events = len(s.exec(select(Event).where(Event.validation == ValidationStatus.PENDING)).all())
        alerts = len(s.exec(select(Alert).where(col(Alert.resolved).is_(False))).all())
        return (f"{alerts} open alert(s) · {events} date(s) to validate · "
                f"{len(declarations(s, Status.SUBMITTED))} to assign · {len(declarations(s, Status.VERIFIED))} to send up")
    rules = len(s.exec(select(DeadlineRule).where(DeadlineRule.validation == ValidationStatus.PENDING)).all())
    penalties = len(s.exec(select(Penalty).where(Penalty.validation == ValidationStatus.PENDING)).all())
    return (f"{len(declarations(s, Status.PENDING_SUPER_ADMIN_APPROVAL))} to decide · "
            f"{len(declarations(s, Status.APPROVED))} to publish · {rules} rule(s) to confirm · "
            f"{penalties} penalty(ies) to validate")


def current_user(s: Session):
    user_id = st.session_state.get("user_id")
    user = s.get(User, user_id) if user_id else None
    if user is None or not user.active:            # a disabled account is logged out at once
        st.session_state.pop("user_id", None)
        return None
    return user


def login_page(s: Session) -> None:
    _, middle, _ = st.columns([1, 1.2, 1])
    with middle:
        st.title("MAJED")
        st.caption("AFI · project follow-up and human validation")
        with st.form("login"):
            username = st.text_input("Username")
            password = st.text_input("Password", type="password")
            if st.form_submit_button("Log in", type="primary"):
                user = auth.login(s, username, password)
                if user:
                    st.session_state["user_id"] = user.id
                    st.rerun()
                st.error("Wrong username or password.")


def main() -> None:
    with Session(engine) as s:
        user = current_user(s)
        if user is None:
            login_page(s)
            return
        deadline_engine.refresh(s)                 # statuses + T-5 / T / T+5 alerts, safe to repeat
        pages = PAGES[user.role]
        with st.sidebar:
            st.markdown("## MAJED")
            st.markdown(f"**{user.full_name}**  \n{ROLE_LABEL[user.role]} · `{user.username}`")
            page = st.radio("Menu", list(pages), key=f"menu_{user.role.value}", label_visibility="collapsed")
            st.divider()
            if st.button("Log out"):
                st.session_state.clear()
                st.rerun()
        st.header(page)
        st.caption(waiting_counts(s, user))
        show_flash()
        pages[page](s, user)


main()
