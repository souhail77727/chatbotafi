"""Step 2 check: walk declarations through the workflow and try forbidden moves.

Run:  python check_workflow.py
It uses its own test file (check_workflow.db), so your real majed.db is not touched.
"""
import shutil
import tempfile
from datetime import date, timedelta
from pathlib import Path

from sqlmodel import Session, SQLModel, create_engine, select

import workflow as wf
from models import (TUNIS, Alert, AlertLevel, AuditLog, Declaration, DecisionType, Milestone, MilestoneStatus, Priority,
                    Project, ProjectType, Role, TaskStatus, User, Verdict)
from models import DeclarationStatus as Status

TEST_DB = Path(__file__).resolve().parent / "check_workflow.db"
TEST_DB.unlink(missing_ok=True)
engine = create_engine(f"sqlite:///{TEST_DB}")
SQLModel.metadata.create_all(engine)
wf.UPLOADS = Path(tempfile.mkdtemp())   # test files go to a temp folder, deleted at the end

passed = 0


def ok(label: str, condition: bool) -> None:
    global passed
    if not condition:
        raise SystemExit(f"FAIL: {label}")
    passed += 1
    print(f"  ok   {label}")


def refused(label: str, error_type: type, fn, *args, **kwargs) -> None:
    """The action must raise error_type. Prints the message the UI would show."""
    try:
        fn(*args, **kwargs)
    except error_type as error:
        ok(f"{label}\n         -> refused: {error}", True)
        return
    raise SystemExit(f"FAIL: {label} was accepted")


with Session(engine) as s:
    boss = User(username="superadmin", full_name="Super Admin", password_hash="x", role=Role.SUPER_ADMIN)
    dg = User(username="dg", full_name="Admin Expert DG", password_hash="x", role=Role.ADMIN_DG)
    agent1 = User(username="agent1", full_name="Agent AFI 1", password_hash="x", role=Role.AGENT_AFI)
    agent2 = User(username="agent2", full_name="Agent AFI 2", password_hash="x", role=Role.AGENT_AFI)
    s.add_all([boss, dg, agent1, agent2])
    s.commit()

    project = Project(type=ProjectType.ENTREPRENEUR, name="Amenagement ZI Kondar 02",
                      company="Ste Bouzguenda Freres", created_by=dg.id)
    s.add(project)
    s.commit()
    step1 = Milestone(project_id=project.id, name="Terrassement", position=1,
                      deadline=date.today() + timedelta(days=4))
    step2 = Milestone(project_id=project.id, name="Voirie", position=2,
                      deadline=date.today() + timedelta(days=30))
    s.add_all([step1, step2])
    s.commit()
    s.add(Alert(milestone_id=step1.id, level=AlertLevel.T_MINUS_5, deadline=step1.deadline, days_late=-4))
    s.commit()

    # ------------------------------------------------------------
    print("\n1) Happy path: submit -> review -> report -> approval -> publish")
    d = wf.submit(s, agent1, step1.id, "Terrassement termine, PV de reception joint.")
    ok("agent1 submits                 -> SUBMITTED", d.status == Status.SUBMITTED)
    att = wf.add_attachment(s, agent1, d.id, "PV reception.pdf", b"%PDF-1.4 test")
    ok("agent1 attaches 'PV reception.pdf'", Path(att.path).read_bytes() == b"%PDF-1.4 test")
    refused("agent1 attaches a .exe", wf.WorkflowError, wf.add_attachment, s, agent1, d.id, "virus.exe", b"x")
    refused("DG tries to attach a file", wf.NotAllowed, wf.add_attachment, s, dg, d.id, "a.pdf", b"x")
    refused("agent1 submits the same step again", wf.WrongStatus, wf.submit, s, agent1, step1.id, "again")
    refused("DG tries to submit", wf.NotAllowed, wf.submit, s, dg, step1.id, "x")
    refused("agent2 tries to start the review", wf.NotAllowed, wf.start_review, s, agent2, d.id, agent2.id)
    refused("DG gives the check to agent1, who submitted it", wf.NotAllowed,
            wf.start_review, s, dg, d.id, agent1.id)

    task = wf.start_review(s, dg, d.id, agent2.id, priority=Priority.HIGH, context="Verifier le PV")
    ok("DG gives the check to agent2   -> UNDER_REVIEW", s.get(Declaration, d.id).status == Status.UNDER_REVIEW)
    ok("a task exists for agent2", task.assigned_to == agent2.id and task.status == TaskStatus.TODO)
    ok("agent2 sees the 'report' button", wf.allowed_actions(s, agent2, d) == ["report"])
    ok("agent1 sees no button", wf.allowed_actions(s, agent1, d) == [])
    refused("agent1 writes the report (not his task)", wf.NotAllowed,
            wf.report, s, agent1, d.id, Verdict.CONFORM)
    refused("Super Admin approves before the check", wf.WrongStatus,
            wf.decide, s, boss, d.id, DecisionType.APPROVED)

    wf.report(s, agent2, d.id, Verdict.CONFORM, "PV signe, conforme au CCAP.")
    ok("agent2 reports CONFORM         -> VERIFIED", d.status == Status.VERIFIED)
    refused("agent2 tries to approve", wf.NotAllowed, wf.decide, s, agent2, d.id, DecisionType.APPROVED)

    wf.send_for_approval(s, dg, d.id)
    ok("DG sends it up                 -> PENDING_SUPER_ADMIN_APPROVAL",
       d.status == Status.PENDING_SUPER_ADMIN_APPROVAL)
    refused("Super Admin rejects without a reason", wf.WorkflowError,
            wf.decide, s, boss, d.id, DecisionType.REJECTED)

    wf.decide(s, boss, d.id, DecisionType.APPROVED)
    ok("Super Admin approves           -> APPROVED", d.status == Status.APPROVED)
    refused("Super Admin approves twice", wf.WrongStatus, wf.decide, s, boss, d.id, DecisionType.APPROVED)
    refused("DG tries to publish", wf.NotAllowed, wf.publish, s, dg, d.id)

    wf.publish(s, boss, d.id)
    ok("Super Admin publishes          -> PUBLISHED", d.status == Status.PUBLISHED)
    ok("milestone 'Terrassement' is DONE", s.get(Milestone, step1.id).status == MilestoneStatus.DONE)
    ok("its T-5 alert is resolved", all(a.resolved for a in s.exec(select(Alert)).all()))
    refused("submit again on a done milestone", wf.WrongStatus, wf.submit, s, agent1, step1.id, "x")

    # ------------------------------------------------------------
    print("\n2) Loop: incomplete -> resubmit -> checked again -> rejected")
    d2 = wf.submit(s, agent1, step2.id, "Voirie terminee.")
    wf.start_review(s, dg, d2.id, agent2.id)
    refused("agent2 says INCOMPLETE without notes", wf.WorkflowError,
            wf.report, s, agent2, d2.id, Verdict.INCOMPLETE)
    wf.report(s, agent2, d2.id, Verdict.INCOMPLETE, "PV de reception manquant.")
    ok("agent2 reports INCOMPLETE      -> NEEDS_MORE_INFORMATION", d2.status == Status.NEEDS_MORE_INFORMATION)

    wf.resubmit(s, agent1, d2.id, "PV de reception ajoute.")
    ok("agent1 adds the PV             -> SUBMITTED", d2.status == Status.SUBMITTED)
    ok("the first text is kept", d2.text.startswith("Voirie terminee.") and "PV de reception ajoute" in d2.text)

    wf.start_review(s, dg, d2.id, agent2.id)
    wf.report(s, agent2, d2.id, Verdict.NOT_CONFORM, "Largeur de chaussee 6 m au lieu de 7 m.")
    ok("agent2 reports NOT_CONFORM     -> VERIFIED (the Super Admin decides)", d2.status == Status.VERIFIED)
    wf.send_for_approval(s, dg, d2.id)
    wf.decide(s, boss, d2.id, DecisionType.REJECTED, "Non conforme au cahier des charges.")
    ok("Super Admin rejects            -> REJECTED", d2.status == Status.REJECTED)
    ok("milestone 'Voirie' stays OPEN", s.get(Milestone, step2.id).status == MilestoneStatus.OPEN)
    d3 = wf.submit(s, agent1, step2.id, "Voirie refaite a 7 m.")
    ok("after a rejection, a new declaration is accepted", d3.status == Status.SUBMITTED)

    # ------------------------------------------------------------
    print("\n3) Disabled account")
    agent2.active = False
    s.add(agent2)
    s.commit()
    refused("DG gives a task to disabled agent2", wf.NotAllowed, wf.start_review, s, dg, d3.id, agent2.id)

    # ------------------------------------------------------------
    print("\n4) Audit log")
    logs = s.exec(select(AuditLog)).all()
    refusals = [log for log in logs if log.action.startswith("refused.")]
    ok(f"{len(logs)} audit rows, {len(refusals)} of them refused attempts (one per refused test)",
       len(refusals) == 15)
    ok("refused actions saved nothing: only 3 declarations exist",
       len(s.exec(select(Declaration)).all()) == 3)
    names = {u.id: u.username for u in s.exec(select(User)).all()}
    print(f"\n  history of declaration {d.id}:")
    for log in wf.history(s, d.id):
        after = log.after or {}
        result = after.get("status") or after.get("reason") or after.get("file", "")
        print(f"    {log.created_at.astimezone(TUNIS):%H:%M:%S}  {names.get(log.user_id, 'system'):10}  "
              f"{log.action:30} {result}")

shutil.rmtree(wf.UPLOADS, ignore_errors=True)
print(f"\nStep 2 OK ({passed} checks passed)")
