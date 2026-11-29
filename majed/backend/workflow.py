"""MAJED - step 2: the validation workflow.

It decides who can move a declaration, and to which status.

    action             who           from                           to
    submit             AGENT_AFI     (new)                          SUBMITTED
    start_review       ADMIN_DG      SUBMITTED                      UNDER_REVIEW  (+ a Task for an Agent AFI)
    report             AGENT_AFI     UNDER_REVIEW                   VERIFIED, or NEEDS_MORE_INFORMATION if INCOMPLETE
    send_for_approval  ADMIN_DG      VERIFIED                       PENDING_SUPER_ADMIN_APPROVAL
    decide             SUPER_ADMIN   PENDING_SUPER_ADMIN_APPROVAL   APPROVED / REJECTED / NEEDS_MORE_INFORMATION
    publish            SUPER_ADMIN   APPROVED                       PUBLISHED     (+ milestone DONE, alerts resolved)
    resubmit           AGENT_AFI     NEEDS_MORE_INFORMATION         SUBMITTED
    attach             AGENT_AFI     SUBMITTED / NEEDS_MORE_INFO    (same)        (+ a proof file)

Every action works the same way:
    1. check the role, the account and the current status
    2. change the data
    3. write an AuditLog row (who, what, before, after)
    4. commit once -> all or nothing
If a check fails: nothing is saved, the refused attempt is logged, and a WorkflowError is raised.
The UI shows the error message to the user (it never contains a stack trace).

Rules on top of the table:
- the person who submitted a declaration cannot be the one who checks it
- only the Agent the task was given to can write the report
- rejecting or asking for more information needs a reason
- one open declaration per milestone at a time
- proof files: only PDF, images, Word, Excel, max 10 MB, stored under uploads/<declaration id>/
"""
import re
from datetime import date
from pathlib import Path
from typing import Optional

from sqlmodel import Session, col, select

from models import (Alert, Attachment, AuditLog, Declaration, Decision, DecisionType, Milestone, MilestoneStatus,
                    Priority, Report, Role, Task, TaskStatus, User, Verdict, now)
from models import DeclarationStatus as Status


# ============================================================
# Errors (safe to show to the user)
# ============================================================
class WorkflowError(Exception):
    """An action was refused. The message explains why."""


class NotAllowed(WorkflowError):
    """Wrong role, disabled account, or not your task."""


class WrongStatus(WorkflowError):
    """The declaration (or milestone) is not at the right step for this action."""


class NotFound(WorkflowError):
    """The id does not exist."""


# ============================================================
# The rules, as data
# ============================================================
# action -> (statuses it can start from, the ONLY role allowed to do it)
RULES: dict[str, tuple[set[Status], Role]] = {
    "submit":            (set(), Role.AGENT_AFI),                        # creates a new declaration
    "start_review":      ({Status.SUBMITTED}, Role.ADMIN_DG),
    "report":            ({Status.UNDER_REVIEW}, Role.AGENT_AFI),
    "send_for_approval": ({Status.VERIFIED}, Role.ADMIN_DG),
    "decide":            ({Status.PENDING_SUPER_ADMIN_APPROVAL}, Role.SUPER_ADMIN),
    "publish":           ({Status.APPROVED}, Role.SUPER_ADMIN),
    "resubmit":          ({Status.NEEDS_MORE_INFORMATION}, Role.AGENT_AFI),
    "attach":            ({Status.SUBMITTED, Status.NEEDS_MORE_INFORMATION}, Role.AGENT_AFI),
}

# a declaration in one of these is finished: its milestone may receive a new one
FINISHED = {Status.REJECTED, Status.PUBLISHED}

UPLOADS = Path(__file__).resolve().parent / "uploads"
ALLOWED_FILES = {".pdf", ".jpg", ".jpeg", ".png", ".doc", ".docx", ".xls", ".xlsx"}
MAX_FILE_MB = 10

DECISION_TO_STATUS = {
    DecisionType.APPROVED: Status.APPROVED,
    DecisionType.REJECTED: Status.REJECTED,
    DecisionType.NEEDS_MORE_INFORMATION: Status.NEEDS_MORE_INFORMATION,
}


# ============================================================
# Small helpers
# ============================================================
def file_problem(filename: str, data: bytes) -> Optional[str]:
    """Why this file is refused, or None if it is fine."""
    extension = Path(filename).suffix.lower()
    if extension not in ALLOWED_FILES:
        return f"File type '{extension or '?'}' is not accepted (PDF, images, Word, Excel)."
    if len(data) > MAX_FILE_MB * 1024 * 1024:
        return f"The file is bigger than {MAX_FILE_MB} MB."
    return None


def store_file(folder: str, filename: str, data: bytes) -> Path:
    """Save under uploads/<folder>/. The name on disk is made safe (no folders, no strange characters)
    and gets a time prefix, so nothing is ever overwritten."""
    safe = re.sub(r"[^A-Za-z0-9._-]", "_", Path(filename.replace("\\", "/")).name)[-80:]
    target = UPLOADS / folder
    target.mkdir(parents=True, exist_ok=True)
    path = target / f"{now():%Y%m%d-%H%M%S-%f}_{safe}"
    path.write_bytes(data)
    return path


def _get(session: Session, model, obj_id: int):
    obj = session.get(model, obj_id)
    if obj is None:
        raise NotFound(f"{model.__name__} {obj_id} does not exist.")
    return obj


def _refuse(session: Session, user: Optional[User], action: str, error: WorkflowError,
            entity_id: Optional[int] = None, entity: Optional[str] = None) -> None:
    """Cancel anything pending, log the refused attempt, then raise the error.
    entity: guessed from the action ("event.record" -> "Event"), "Declaration" for the workflow actions."""
    entity = entity or (action.split(".")[0].capitalize() if "." in action else "Declaration")
    user_id = user.id if user else None
    session.rollback()
    session.add(AuditLog(user_id=user_id, action=f"refused.{action}", entity=entity,
                         entity_id=entity_id, after={"reason": str(error)}))
    session.commit()
    raise error


def _check(session: Session, user: User, action: str, decl: Optional[Declaration] = None) -> None:
    """Role + account + status check for one action."""
    starts_from, role = RULES[action]
    decl_id = decl.id if decl else None
    if not user.active:
        _refuse(session, user, action, NotAllowed("This account is disabled."), decl_id)
    if user.role != role:
        _refuse(session, user, action,
                NotAllowed(f"Only {role.value} can do '{action}' (you are {user.role.value})."), decl_id)
    if decl is not None and decl.status not in starts_from:
        needed = ", ".join(sorted(s.value for s in starts_from))
        _refuse(session, user, action,
                WrongStatus(f"'{action}' needs status {needed}, but declaration {decl.id} is "
                            f"{decl.status.value}."), decl_id)


def _move(session: Session, user: User, decl: Declaration, new_status: Status, action: str,
          extra: Optional[dict] = None) -> None:
    """Change the status and add the audit row. The caller commits."""
    before = decl.status
    decl.status = new_status
    session.add(decl)
    session.add(AuditLog(user_id=user.id, action=f"declaration.{action}", entity="Declaration",
                         entity_id=decl.id, before={"status": before.value},
                         after={"status": new_status.value, **(extra or {})}))


def _open_task(session: Session, declaration_id: int) -> Optional[Task]:
    """The task currently in progress for this declaration (the latest one not DONE)."""
    query = (select(Task)
             .where(Task.declaration_id == declaration_id, Task.status != TaskStatus.DONE)
             .order_by(col(Task.id).desc()))
    return session.exec(query).first()


# ============================================================
# The 7 actions
# ============================================================
def submit(session: Session, user: User, milestone_id: int, text: str) -> Declaration:
    """An Agent AFI declares 'this step is done' (on behalf of the company)."""
    _check(session, user, "submit")
    step = _get(session, Milestone, milestone_id)
    if step.status == MilestoneStatus.DONE:
        _refuse(session, user, "submit", WrongStatus(f"Milestone '{step.name}' is already done."))
    if not text.strip():
        _refuse(session, user, "submit", WorkflowError("The declaration text is empty."))
    already = session.exec(select(Declaration).where(
        Declaration.milestone_id == step.id, col(Declaration.status).not_in(FINISHED))).first()
    if already:
        _refuse(session, user, "submit",
                WrongStatus(f"Declaration {already.id} for this milestone is still in progress "
                            f"({already.status.value})."))

    decl = Declaration(project_id=step.project_id, milestone_id=step.id, text=text.strip(),
                       submitted_by=user.id)
    session.add(decl)
    session.flush()                                   # gives decl an id before the audit row
    session.add(AuditLog(user_id=user.id, action="declaration.submit", entity="Declaration",
                         entity_id=decl.id, before=None, after={"status": decl.status.value}))
    session.commit()
    return decl


def start_review(session: Session, user: User, declaration_id: int, agent_id: int,
                 priority: Priority = Priority.NORMAL, due_date: Optional[date] = None,
                 context: Optional[str] = None) -> Task:
    """The Admin DG gives the declaration to an Agent AFI to check."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "start_review", decl)
    agent = session.get(User, agent_id)
    if agent is None or agent.role != Role.AGENT_AFI or not agent.active:
        _refuse(session, user, "start_review",
                NotAllowed("The task must go to an active Agent AFI."), decl.id)
    if agent.id == decl.submitted_by:
        _refuse(session, user, "start_review",
                NotAllowed("The person who submitted a declaration cannot check it."), decl.id)

    task = Task(declaration_id=decl.id, assigned_to=agent.id, assigned_by=user.id,
                priority=priority, due_date=due_date, context=context)
    session.add(task)
    _move(session, user, decl, Status.UNDER_REVIEW, "start_review", {"assigned_to": agent.id})
    session.commit()
    # Step 4: the AI agent analyses the declaration here. It only writes an AIAnalysis row.
    return task


def report(session: Session, user: User, declaration_id: int, verdict: Verdict,
           notes: str = "") -> Report:
    """The Agent AFI who got the task writes the human report (after reading the AI analysis)."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "report", decl)
    task = _open_task(session, decl.id)
    if task is None or task.assigned_to != user.id:
        _refuse(session, user, "report", NotAllowed("This declaration is not assigned to you."), decl.id)
    if verdict != Verdict.CONFORM and not notes.strip():
        _refuse(session, user, "report",
                WorkflowError("Write in the notes what is wrong or missing."), decl.id)

    rep = Report(declaration_id=decl.id, task_id=task.id, author_id=user.id, verdict=verdict,
                 notes=notes.strip())
    task.status = TaskStatus.DONE
    session.add_all([rep, task])
    new_status = Status.NEEDS_MORE_INFORMATION if verdict == Verdict.INCOMPLETE else Status.VERIFIED
    _move(session, user, decl, new_status, "report", {"verdict": verdict.value})
    session.commit()
    return rep


def send_for_approval(session: Session, user: User, declaration_id: int) -> Declaration:
    """The Admin DG reads the report and sends the file up to the Super Admin."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "send_for_approval", decl)
    _move(session, user, decl, Status.PENDING_SUPER_ADMIN_APPROVAL, "send_for_approval")
    session.commit()
    return decl


def decide(session: Session, user: User, declaration_id: int, decision: DecisionType,
           reason: str = "") -> Decision:
    """The human validation: the Super Admin approves, rejects, or asks for more."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "decide", decl)
    if decision != DecisionType.APPROVED and not reason.strip():
        _refuse(session, user, "decide",
                WorkflowError("A reason is required to reject or to ask for more information."), decl.id)

    dec = Decision(declaration_id=decl.id, decided_by=user.id, decision=decision, reason=reason.strip())
    session.add(dec)
    _move(session, user, decl, DECISION_TO_STATUS[decision], "decide", {"decision": decision.value})
    session.commit()
    return dec


def publish(session: Session, user: User, declaration_id: int) -> Milestone:
    """'If he accepts, we change': the approved declaration becomes official data."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "publish", decl)

    step = _get(session, Milestone, decl.milestone_id)
    step.status = MilestoneStatus.DONE
    step.done_at = now()
    alerts = session.exec(select(Alert).where(Alert.milestone_id == step.id,
                                              col(Alert.resolved).is_(False))).all()
    for alert in alerts:
        alert.resolved = True
    session.add(step)
    session.add_all(alerts)
    _move(session, user, decl, Status.PUBLISHED, "publish", {"alerts_resolved": len(alerts)})
    session.add(AuditLog(user_id=user.id, action="milestone.done", entity="Milestone", entity_id=step.id,
                         before={"status": MilestoneStatus.OPEN.value},
                         after={"status": MilestoneStatus.DONE.value, "by_declaration": decl.id}))
    session.commit()
    return step


def resubmit(session: Session, user: User, declaration_id: int, extra_text: str) -> Declaration:
    """After 'needs more information': the Agent AFI adds what was missing and sends it again.
    The old text is kept: the new part is added below it with the date."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "resubmit", decl)
    if not extra_text.strip():
        _refuse(session, user, "resubmit", WorkflowError("Write what was added."), decl.id)

    decl.text = f"{decl.text}\n\n[added {now():%d/%m/%Y %H:%M}] {extra_text.strip()}"
    _move(session, user, decl, Status.SUBMITTED, "resubmit")
    session.commit()
    return decl


def add_attachment(session: Session, user: User, declaration_id: int, filename: str,
                   data: bytes) -> Attachment:
    """An Agent AFI adds a proof file (PV, photo, invoice...) while the declaration is still open."""
    decl = _get(session, Declaration, declaration_id)
    _check(session, user, "attach", decl)
    problem = file_problem(filename, data)
    if problem:
        _refuse(session, user, "attach", WorkflowError(problem), decl.id)
    path = store_file(str(decl.id), filename, data)

    att = Attachment(declaration_id=decl.id, filename=Path(filename).name, path=str(path), uploaded_by=user.id)
    session.add(att)
    session.flush()
    session.add(AuditLog(user_id=user.id, action="declaration.attach", entity="Declaration", entity_id=decl.id,
                         after={"file": att.filename, "attachment_id": att.id}))
    session.commit()
    return att


# ============================================================
# For the UI (step 3)
# ============================================================
def allowed_actions(session: Session, user: User, decl: Declaration) -> list[str]:
    """The buttons this user should see for this declaration, right now."""
    actions = [action for action, (starts_from, role) in RULES.items()
               if user.active and user.role == role and decl.status in starts_from]
    if "report" in actions:
        task = _open_task(session, decl.id)
        if task is None or task.assigned_to != user.id:
            actions.remove("report")
    return actions


def history(session: Session, declaration_id: int) -> list[AuditLog]:
    """Everything that happened to one declaration, oldest first (refused attempts included)."""
    query = (select(AuditLog)
             .where(AuditLog.entity == "Declaration", AuditLog.entity_id == declaration_id)
             .order_by(col(AuditLog.id)))
    return list(session.exec(query).all())
