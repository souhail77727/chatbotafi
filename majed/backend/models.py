"""MAJED - every object of the system, as Python classes.

SQLModel = one class is BOTH a Python object and a database table.
    class User(SQLModel, table=True)  ->  a table "user" in the database
    User(username="sami", role=Role.AGENT_AFI)  ->  one row

Design rules (from the team plan):
- The 3 humans are ONE class `User` with a `role` (composition over inheritance).
- The AI agent is NOT a user: it only writes `AIAnalysis` rows, never decisions.
- Human validation = a status change on `Declaration`, recorded in `Decision` + `AuditLog`.
- Nothing is ever overwritten silently: extensions, decisions and changes are kept as history.
- A fact that STARTS or STOPS a deadline is an `Event` (date + proof + who entered it + who validated it).
- A `Deadline` is computed by code from an `Event` and a `DeadlineRule`, with the calculation written out.
  Never typed by hand, never computed by the AI. A recalculation adds a new row that replaces the old one.
- Rules are labelled LEGAL / CONTRACTUAL / INTERNAL / INDICATIVE: a 5-day reminder is never a legal deadline.
"""
from datetime import date, datetime, timedelta, timezone
from enum import Enum
from typing import Optional

from sqlalchemy import JSON, Column, UniqueConstraint
from sqlmodel import Field, SQLModel


# Tunisia is UTC+1 all year (no daylight saving): a fixed offset, no extra package needed.
TUNIS = timezone(timedelta(hours=1), "Africa/Tunis")


def now() -> datetime:
    """Every timestamp is timezone-aware, in Tunisian time."""
    return datetime.now(TUNIS)


# ============================================================
# Enums: the fixed lists of values (shared with the frontend)
# ============================================================
class Role(str, Enum):
    SUPER_ADMIN = "SUPER_ADMIN"      # validates official knowledge + approves declarations
    ADMIN_DG = "ADMIN_DG"            # assigns tasks, follows projects, alerts, reports
    AGENT_AFI = "AGENT_AFI"          # human AFI employee: does the tasks, writes reports


class ProjectType(str, Enum):
    ENTREPRENEUR = "ENTREPRENEUR"    # a company won a tender to do works
    INVESTISSEUR = "INVESTISSEUR"    # an investor bought industrial land


class DeclarationStatus(str, Enum):
    SUBMITTED = "SUBMITTED"
    UNDER_REVIEW = "UNDER_REVIEW"
    NEEDS_MORE_INFORMATION = "NEEDS_MORE_INFORMATION"
    VERIFIED = "VERIFIED"
    PENDING_SUPER_ADMIN_APPROVAL = "PENDING_SUPER_ADMIN_APPROVAL"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    PUBLISHED = "PUBLISHED"


class TaskStatus(str, Enum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    DONE = "DONE"


class Priority(str, Enum):
    LOW = "LOW"
    NORMAL = "NORMAL"
    HIGH = "HIGH"


class Verdict(str, Enum):            # what the human Agent AFI concludes
    CONFORM = "CONFORM"
    NOT_CONFORM = "NOT_CONFORM"
    INCOMPLETE = "INCOMPLETE"


class DecisionType(str, Enum):       # what the Super Admin decides
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"
    NEEDS_MORE_INFORMATION = "NEEDS_MORE_INFORMATION"


class MilestoneStatus(str, Enum):
    OPEN = "OPEN"
    DONE = "DONE"                    # only after an APPROVED declaration


class AlertLevel(str, Enum):
    T_MINUS_5 = "T_MINUS_5"          # 5 days before the deadline
    T = "T"                          # deadline reached, no accepted declaration
    T_PLUS_5 = "T_PLUS_5"            # more than 5 days late -> escalation


class DocCategory(str, Enum):        # the legal strength of a document (spec BF03)
    REGULATION = "REGULATION"        # decree, law, arrete (JORT)
    CONTRACTUAL = "CONTRACTUAL"      # CCAG, cahier des charges, contract
    INTERNAL = "INTERNAL"            # AFI note, manual, DG decision
    DOCTRINE = "DOCTRINE"            # ONMP / HAICOP guide, FAQ, answer


class DocStatus(str, Enum):          # is the text still applicable?
    DRAFT = "DRAFT"
    IN_FORCE = "IN_FORCE"
    MODIFIED = "MODIFIED"
    REPEALED = "REPEALED"


class ValidationStatus(str, Enum):   # has the Super Admin validated it?
    PENDING = "PENDING"
    VALIDATED = "VALIDATED"
    REJECTED = "REJECTED"


class MarketNature(str, Enum):       # nature of the contract (art. 50 thresholds, art. 101 delays)
    WORKS = "WORKS"                  # travaux
    SUPPLIES = "SUPPLIES"            # fournitures
    SERVICES = "SERVICES"            # services
    STUDIES = "STUDIES"              # etudes


class DeadlineCategory(str, Enum):   # where a deadline comes from (spec section VI, BF03)
    LEGAL = "LEGAL"                  # written in a text: decree 2014-1039, art. 72...
    CONTRACTUAL = "CONTRACTUAL"      # written in the contract / CCAP / CCAG / tender documents
    INTERNAL = "INTERNAL"            # decided by AFI (note, DG decision)
    INDICATIVE = "INDICATIVE"        # a recommendation, no obligation


class DayType(str, Enum):            # how days are counted. The spec says: never assume it
    CALENDAR = "CALENDAR"
    WORKING = "WORKING"              # skips weekends and Holiday rows


class EventType(str, Enum):
    """Dated facts. Each one can start (trigger) or stop (close) deadlines."""
    # procurement
    TENDER_PUBLISHED = "TENDER_PUBLISHED"                  # call published (TUNEPS, press)
    OFFERS_OPENED = "OFFERS_OPENED"                        # opening: starts the offer validity (J120)
    MISSING_DOCS_REQUESTED = "MISSING_DOCS_REQUESTED"      # art. 60
    EVALUATION_REPORT_SENT = "EVALUATION_REPORT_SENT"      # report sent to the control commission
    EVALUATION_FILE_COMPLETE = "EVALUATION_FILE_COMPLETE"  # complete file received: starts art. 72 (20 days)
    CONTROL_OPINION = "CONTROL_OPINION"                    # control commission opinion: closes art. 72
    BOARD_APPROVAL = "BOARD_APPROVAL"                      # conseil d'administration
    AWARD_PUBLISHED = "AWARD_PUBLISHED"
    # contract
    CONTRACT_SIGNED = "CONTRACT_SIGNED"
    CONTRACT_APPROVED = "CONTRACT_APPROVED"
    CONTRACT_NOTIFIED = "CONTRACT_NOTIFIED"
    SERVICE_ORDER_START = "SERVICE_ORDER_START"            # ordre de service de commencement
    SERVICE_ORDER_STOP = "SERVICE_ORDER_STOP"              # ordre d'arret
    SERVICE_ORDER_RESUME = "SERVICE_ORDER_RESUME"          # ordre de reprise
    DELIVERY = "DELIVERY"                                  # supplies delivered: starts art. 101 (15 days)
    AMENDMENT_SIGNED = "AMENDMENT_SIGNED"
    # payments (art. 101-103)
    STATEMENT_RECEIVED = "STATEMENT_RECEIVED"              # decompte received: starts art. 101 (8 days, works)
    STATEMENT_ACCEPTED = "STATEMENT_ACCEPTED"              # constatation: starts art. 102 and 103
    PAYMENT_BLOCKED = "PAYMENT_BLOCKED"                    # reasons notified (art. 102)
    PAYMENT_ORDER_ISSUED = "PAYMENT_ORDER_ISSUED"          # mandatement
    PAYMENT_ORDER_RECEIVED = "PAYMENT_ORDER_RECEIVED"      # by the accountant: starts 15 days (art. 103)
    PAYMENT_MADE = "PAYMENT_MADE"
    # receptions and final settlement (art. 104)
    PROVISIONAL_RECEPTION = "PROVISIONAL_RECEPTION"
    FINAL_RECEPTION = "FINAL_RECEPTION"                    # starts art. 104 (90 days)
    SETTLEMENT_SUBMITTED = "SETTLEMENT_SUBMITTED"          # final settlement sent: closes the 90 days
    SETTLEMENT_FILE_COMPLETE = "SETTLEMENT_FILE_COMPLETE"  # starts the commission's 20 days
    SETTLEMENT_OPINION = "SETTLEMENT_OPINION"              # closes the 20 days
    OTHER = "OTHER"


class DeadlineStatus(str, Enum):
    OPEN = "OPEN"
    MET = "MET"                      # the closing event happened in time
    MISSED = "MISSED"                # due date passed without the closing event
    SUSPENDED = "SUSPENDED"
    REPLACED = "REPLACED"            # recalculated: see the row that replaces it
    CANCELLED = "CANCELLED"


class SuspensionKind(str, Enum):
    SUSPENSION = "SUSPENSION"        # the count stops between start and end
    INTERRUPTION = "INTERRUPTION"    # the count starts again from zero at the end
    EXTENSION = "EXTENSION"          # prorogation: extra_days are added


class ContractStatus(str, Enum):
    DRAFT = "DRAFT"
    SIGNED = "SIGNED"
    IN_PROGRESS = "IN_PROGRESS"
    SUSPENDED = "SUSPENDED"
    PROVISIONALLY_RECEIVED = "PROVISIONALLY_RECEIVED"
    FINALLY_RECEIVED = "FINALLY_RECEIVED"
    SETTLED = "SETTLED"              # reglement definitif done
    TERMINATED = "TERMINATED"        # resiliation


class GuaranteeKind(str, Enum):
    PROVISIONAL = "PROVISIONAL"      # caution provisoire (bidder)
    FINAL = "FINAL"                  # caution definitive
    RETENTION = "RETENTION"          # retenue de garantie
    ADVANCE = "ADVANCE"              # caution d'avance


class GuaranteeStatus(str, Enum):
    ACTIVE = "ACTIVE"
    RELEASED = "RELEASED"            # mainlevee
    CALLED = "CALLED"                # saisie by AFI


class AmendmentStatus(str, Enum):
    DRAFT = "DRAFT"
    WAITING_OPINION = "WAITING_OPINION"   # prior opinion required: cannot be applied yet (BF13)
    READY_TO_SIGN = "READY_TO_SIGN"
    SIGNED = "SIGNED"
    CANCELLED = "CANCELLED"


class PaymentKind(str, Enum):
    ADVANCE = "ADVANCE"              # avance
    INSTALLMENT = "INSTALLMENT"      # acompte (decompte provisoire)
    FINAL = "FINAL"                  # solde (decompte definitif)


class PaymentStatus(str, Enum):
    RECEIVED = "RECEIVED"            # statement received by AFI
    ACCEPTED = "ACCEPTED"            # constatation done
    BLOCKED = "BLOCKED"              # reasons notified to the company (art. 102)
    ORDERED = "ORDERED"              # payment order issued (mandatement)
    PAID = "PAID"


class ReceptionKind(str, Enum):
    PROVISIONAL = "PROVISIONAL"
    FINAL = "FINAL"


# ============================================================
# People
# ============================================================
class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    username: str = Field(unique=True, index=True)
    full_name: str
    password_hash: str               # never the password itself
    role: Role
    active: bool = True
    created_at: datetime = Field(default_factory=now)


# ============================================================
# Tenders and projects
# ============================================================
class Tender(SQLModel, table=True):
    """One appel d'offres (or one lot), e.g. imported from AFI's Excel sheet."""
    id: Optional[int] = Field(default=None, primary_key=True)
    ref: str = Field(index=True)                     # "02/2026", "القسط 1 04/2026"
    object: str                                      # what is bought / built
    nature: Optional[str] = None                     # procedure, as in the sheet: عادية, مبسطة, إطارية...
    market_nature: Optional[MarketNature] = None     # works / supplies / services / studies
    opening_date: Optional[datetime] = None          # opening on TUNEPS
    validity_deadline: Optional[datetime] = None     # J120 as imported; the engine recomputes it as a Deadline
    control_opinion: Optional[str] = None            # CM / CSM opinion, e.g. "Approuvé"
    control_opinion_date: Optional[date] = None
    board_number: Optional[str] = None               # conseil d'administration n°
    board_date: Optional[date] = None
    awardee: Optional[str] = None                    # company that won
    amount_dt: Optional[float] = None                # contract amount in DT
    status_text: Optional[str] = None                # free text from the sheet
    signature_date: Optional[date] = None
    source: str = "manual"                           # "excel:<file>:row <n>" when imported
    validation: ValidationStatus = ValidationStatus.PENDING   # official only once validated
    validated_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Project(SQLModel, table=True):
    """What is followed after a tender is awarded (ENTREPRENEUR) or land is bought (INVESTISSEUR)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    type: ProjectType
    name: str
    company: str                                     # entrepreneur or investor
    tender_id: Optional[int] = Field(default=None, foreign_key="tender.id")   # ENTREPRENEUR
    contract_id: Optional[int] = Field(default=None, foreign_key="contract.id")  # ENTREPRENEUR
    land_ref: Optional[str] = None                   # INVESTISSEUR: lot / zone of the land
    contract_ref: Optional[str] = None
    active: bool = True
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Milestone(SQLModel, table=True):
    """One step of a project, with a deadline. Steps are configured per project, never hard-coded."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: int = Field(foreign_key="project.id", index=True)
    name: str
    position: int = 1                                # order in the project
    deadline: date                                   # current deadline (after extensions)
    status: MilestoneStatus = MilestoneStatus.OPEN
    done_at: Optional[datetime] = None


class DeadlineExtension(SQLModel, table=True):
    """History of every deadline change: the old deadline is never lost."""
    id: Optional[int] = Field(default=None, primary_key=True)
    milestone_id: int = Field(foreign_key="milestone.id", index=True)
    old_deadline: date
    new_deadline: date
    reason: str
    decided_by: int = Field(foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


# ============================================================
# Declarations and their review (the validation workflow)
# ============================================================
class Declaration(SQLModel, table=True):
    """'This step is done': submitted, then checked, then approved by a human."""
    id: Optional[int] = Field(default=None, primary_key=True)
    project_id: int = Field(foreign_key="project.id", index=True)
    milestone_id: int = Field(foreign_key="milestone.id", index=True)
    text: str
    submitted_by: int = Field(foreign_key="user.id")
    submitted_at: datetime = Field(default_factory=now)
    status: DeclarationStatus = DeclarationStatus.SUBMITTED


class Attachment(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    declaration_id: int = Field(foreign_key="declaration.id", index=True)
    filename: str
    path: str                                        # where the file is stored
    uploaded_by: int = Field(foreign_key="user.id")
    uploaded_at: datetime = Field(default_factory=now)


class Task(SQLModel, table=True):
    """The Admin DG gives a declaration to check to a human Agent AFI."""
    id: Optional[int] = Field(default=None, primary_key=True)
    declaration_id: int = Field(foreign_key="declaration.id", index=True)
    assigned_to: int = Field(foreign_key="user.id", index=True)    # an AGENT_AFI
    assigned_by: int = Field(foreign_key="user.id")                # an ADMIN_DG
    priority: Priority = Priority.NORMAL
    due_date: Optional[date] = None
    context: Optional[str] = None                    # instructions from the DG
    status: TaskStatus = TaskStatus.TODO
    created_at: datetime = Field(default_factory=now)


class AIAnalysis(SQLModel, table=True):
    """Written by the AI agent. A RECOMMENDATION, never a decision."""
    id: Optional[int] = Field(default=None, primary_key=True)
    declaration_id: int = Field(foreign_key="declaration.id", index=True)
    task_id: Optional[int] = Field(default=None, foreign_key="task.id")
    findings: list = Field(default_factory=list, sa_column=Column(JSON))        # what it noticed
    missing_items: list = Field(default_factory=list, sa_column=Column(JSON))   # documents missing
    sources: list = Field(default_factory=list, sa_column=Column(JSON))         # [{"title", "ref"}]
    confidence: float = 0.0                          # 0-1
    recommendation: str = ""
    model: str = ""                                  # which LLM produced it
    created_at: datetime = Field(default_factory=now)


class Report(SQLModel, table=True):
    """Written and signed by the HUMAN Agent AFI, after reading the AI analysis."""
    id: Optional[int] = Field(default=None, primary_key=True)
    declaration_id: int = Field(foreign_key="declaration.id", index=True)
    task_id: Optional[int] = Field(default=None, foreign_key="task.id")
    author_id: int = Field(foreign_key="user.id")
    verdict: Verdict
    notes: str = ""
    created_at: datetime = Field(default_factory=now)


class Decision(SQLModel, table=True):
    """The human validation: the Super Admin approves, rejects or asks for more."""
    id: Optional[int] = Field(default=None, primary_key=True)
    declaration_id: int = Field(foreign_key="declaration.id", index=True)
    decided_by: int = Field(foreign_key="user.id")   # a SUPER_ADMIN
    decision: DecisionType
    reason: str = ""
    created_at: datetime = Field(default_factory=now)


# ============================================================
# Deadlines and alerts
# ============================================================
class Alert(SQLModel, table=True):
    """T-5 / T / T+5, on a project milestone OR on a computed Deadline. Never duplicated.
    Its basis (rule, article, calculation) is shown from the Deadline it points to."""
    __table_args__ = (
        UniqueConstraint("milestone_id", "level", "deadline", name="one_alert_per_level"),
        UniqueConstraint("deadline_id", "level", "deadline", name="one_deadline_alert_per_level"),
    )

    id: Optional[int] = Field(default=None, primary_key=True)
    milestone_id: Optional[int] = Field(default=None, foreign_key="milestone.id", index=True)
    deadline_id: Optional[int] = Field(default=None, foreign_key="deadline.id", index=True)
    level: AlertLevel
    deadline: date                                   # the deadline it was computed for
    days_late: int = 0                               # negative = days left
    responsible_id: Optional[int] = Field(default=None, foreign_key="user.id")
    resolved: bool = False
    created_at: datetime = Field(default_factory=now)


# ============================================================
# Contract follow-up (BF11 - BF15)
# ============================================================
class Contract(SQLModel, table=True):
    """The marche signed after a tender. Its dates (signature, notification, OS...) are Events."""
    id: Optional[int] = Field(default=None, primary_key=True)
    tender_id: Optional[int] = Field(default=None, foreign_key="tender.id", index=True)
    ref: str = Field(index=True)                     # marche n°
    lot: Optional[str] = None
    contractor: str                                  # the company
    market_nature: Optional[MarketNature] = None
    amount_ttc: float                                # initial amount, DT
    duration_days: Optional[int] = None              # contractual execution time
    ccag: Optional[str] = None                       # which CCAG applies
    penalty_rate: Optional[float] = None             # per day late, as a fraction: 0.001 = 1/1000
    penalty_cap: Optional[float] = None              # maximum, as a fraction of the amount: 0.05 = 5%
    status: ContractStatus = ContractStatus.DRAFT
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Guarantee(SQLModel, table=True):
    """Caution provisoire / definitive, retenue de garantie, caution d'avance (BF11)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    contract_id: Optional[int] = Field(default=None, foreign_key="contract.id", index=True)
    tender_id: Optional[int] = Field(default=None, foreign_key="tender.id")   # provisional: before the contract
    kind: GuaranteeKind
    amount: float
    issuer: Optional[str] = None                     # bank
    reference: Optional[str] = None
    issued_on: Optional[date] = None
    expires_on: Optional[date] = None                # written on the document
    status: GuaranteeStatus = GuaranteeStatus.ACTIVE
    released_on: Optional[date] = None
    file_path: Optional[str] = None
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Amendment(SQLModel, table=True):
    """Avenant (BF13). If a prior opinion is required, it stays WAITING_OPINION until it is given."""
    id: Optional[int] = Field(default=None, primary_key=True)
    contract_id: int = Field(foreign_key="contract.id", index=True)
    number: int                                      # avenant n°
    object: str
    amount_change: float = 0.0                       # DT, + or -
    days_change: int = 0                             # execution time, + or -
    needs_prior_opinion: bool = False
    prior_opinion: Optional[str] = None              # commission opinion, e.g. "favorable"
    prior_opinion_date: Optional[date] = None
    status: AmendmentStatus = AmendmentStatus.DRAFT
    file_path: Optional[str] = None
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Payment(SQLModel, table=True):
    """One decompte and its payment (BF12). Its dates are Events (entity="Payment")."""
    id: Optional[int] = Field(default=None, primary_key=True)
    contract_id: int = Field(foreign_key="contract.id", index=True)
    number: int                                      # decompte n°
    kind: PaymentKind
    amount_ttc: float
    status: PaymentStatus = PaymentStatus.RECEIVED
    blocked_reason: Optional[str] = None             # art. 102
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Reception(SQLModel, table=True):
    """Provisional or final reception, with its reserves (BF15). Its date is an Event (entity="Reception")."""
    id: Optional[int] = Field(default=None, primary_key=True)
    contract_id: int = Field(foreign_key="contract.id", index=True)
    kind: ReceptionKind
    pv_ref: Optional[str] = None                     # proces-verbal n°
    reserves: list = Field(default_factory=list, sa_column=Column(JSON))
    reserves_lifted: bool = False
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Penalty(SQLModel, table=True):
    """Late penalty (BF14). Computed by code from the contract terms; the formula is stored and shown.
    It only counts once a human validated it."""
    id: Optional[int] = Field(default=None, primary_key=True)
    contract_id: int = Field(foreign_key="contract.id", index=True)
    deadline_id: Optional[int] = Field(default=None, foreign_key="deadline.id")
    milestone_id: Optional[int] = Field(default=None, foreign_key="milestone.id")
    days_late: int
    base_amount: float                               # DT the rate applies to
    rate: float                                      # per day, from the contract
    cap: Optional[float] = None                      # max fraction, from the contract
    amount: float                                    # result, DT
    formula: str                                     # "14 575 354.538 x 0.001 x 12 days = ..."
    validation: ValidationStatus = ValidationStatus.PENDING
    validated_by: Optional[int] = Field(default=None, foreign_key="user.id")
    validated_at: Optional[datetime] = None
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")   # None = computed by the engine
    created_at: datetime = Field(default_factory=now)


# ============================================================
# The deadline engine (spec section VI): rules + events -> deadlines
# ============================================================
class DeadlineRule(SQLModel, table=True):
    """One line of the deadline referential, e.g. art. 72: 20 days from a complete file.
    Only VALIDATED rules are used by the engine."""
    id: Optional[int] = Field(default=None, primary_key=True)
    code: str = Field(unique=True, index=True)       # "ART72_CONTROL_OPINION"
    label: str
    category: DeadlineCategory
    legal_doc_id: Optional[int] = Field(default=None, foreign_key="legaldoc.id")
    article: Optional[str] = None                    # "art. 72"
    trigger_event: EventType                         # this event starts the count
    closing_events: list = Field(default_factory=list, sa_column=Column(JSON))   # any of these = deadline met
    days: int                                        # ignored when days_from_contract
    days_from_contract: bool = False                 # days = contract duration + signed amendments
    penalty_applies: bool = False                    # closing late proposes a Penalty (contract terms)
    day_type: Optional[DayType] = None               # None = not confirmed yet: the engine refuses to compute
    market_nature: Optional[MarketNature] = None     # None = all; art. 101 differs for works and supplies
    reminder_days: int = 5                           # internal parameter (T-5), never a legal deadline
    escalation_days: int = 5                         # internal parameter (T+5)
    note: str = ""                                   # e.g. "45 days in the special case of the text"
    effective_from: Optional[date] = None
    active: bool = True
    validation: ValidationStatus = ValidationStatus.PENDING
    validated_by: Optional[int] = Field(default=None, foreign_key="user.id")
    validated_at: Optional[datetime] = None
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Event(SQLModel, table=True):
    """A dated fact with its proof: 'complete file received on 20/11/2026, PV n° 12'.
    Keeps who entered the date and who validated it (spec 6.1)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    type: EventType
    event_date: date
    tender_id: Optional[int] = Field(default=None, foreign_key="tender.id", index=True)
    contract_id: Optional[int] = Field(default=None, foreign_key="contract.id", index=True)
    project_id: Optional[int] = Field(default=None, foreign_key="project.id", index=True)
    entity: Optional[str] = None                     # what exactly: "Payment", "Reception", "Amendment"
    entity_id: Optional[int] = None
    reference: Optional[str] = None                  # the proof: "PV n° 12", "OS n° 3", "lettre n° 1234"
    description: str = ""
    file_path: Optional[str] = None                  # scanned proof
    details: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    entered_by: int = Field(foreign_key="user.id")
    entered_at: datetime = Field(default_factory=now)
    validation: ValidationStatus = ValidationStatus.PENDING
    validated_by: Optional[int] = Field(default=None, foreign_key="user.id")
    validated_at: Optional[datetime] = None


class Deadline(SQLModel, table=True):
    """A computed deadline: rule + trigger event -> due date, with the calculation written out.
    A recalculation (suspension, extension, amendment) creates a NEW row with replaces_id."""
    id: Optional[int] = Field(default=None, primary_key=True)
    rule_id: int = Field(foreign_key="deadlinerule.id", index=True)
    trigger_event_id: int = Field(foreign_key="event.id")
    closing_event_id: Optional[int] = Field(default=None, foreign_key="event.id")
    tender_id: Optional[int] = Field(default=None, foreign_key="tender.id", index=True)
    contract_id: Optional[int] = Field(default=None, foreign_key="contract.id", index=True)
    project_id: Optional[int] = Field(default=None, foreign_key="project.id", index=True)
    start_date: date
    due_date: date
    calculation: str                                 # "22/05/2026 + 120 calendar days = 19/09/2026 (...)"
    details: Optional[dict] = Field(default=None, sa_column=Column(JSON))   # days, suspended days, holidays...
    responsible_id: Optional[int] = Field(default=None, foreign_key="user.id")
    status: DeadlineStatus = DeadlineStatus.OPEN
    closed_on: Optional[date] = None
    replaces_id: Optional[int] = Field(default=None, foreign_key="deadline.id")
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")   # None = the engine
    created_at: datetime = Field(default_factory=now)


class Suspension(SQLModel, table=True):
    """Suspension, interruption or extension of a deadline. Always backed by a dated document."""
    id: Optional[int] = Field(default=None, primary_key=True)
    deadline_id: int = Field(foreign_key="deadline.id", index=True)
    kind: SuspensionKind
    start_date: date
    end_date: Optional[date] = None                  # None = still running
    extra_days: Optional[int] = None                 # for EXTENSION
    reason: str
    document_ref: str                                # required: "OS d'arret n° 3"
    document_date: date                              # required
    file_path: Optional[str] = None
    decided_by: int = Field(foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class Holiday(SQLModel, table=True):
    """Official non-working days. Used only by rules that count WORKING days."""
    id: Optional[int] = Field(default=None, primary_key=True)
    day: date = Field(unique=True, index=True)
    label: str
    source: Optional[str] = None                     # the text that sets it


# ============================================================
# Knowledge: legal and internal documents
# ============================================================
class LegalDoc(SQLModel, table=True):
    """A text of the knowledge base. Used by the chat ONLY once the Super Admin validated it."""
    id: Optional[int] = Field(default=None, primary_key=True)
    title: str
    reference: str                                   # "Décret n° 2014-1039", "Note DG n° 12/2026"
    category: DocCategory
    status: DocStatus = DocStatus.IN_FORCE
    version: str = "1"
    issuer: Optional[str] = None                     # Présidence du Gouvernement, AFI DG, ONMP...
    published_date: Optional[date] = None
    effective_date: Optional[date] = None            # which version applies to which facts
    url: Optional[str] = None
    file_path: Optional[str] = None
    replaces_id: Optional[int] = Field(default=None, foreign_key="legaldoc.id")   # older version
    validation: ValidationStatus = ValidationStatus.PENDING
    validated_by: Optional[int] = Field(default=None, foreign_key="user.id")
    validated_at: Optional[datetime] = None
    created_by: Optional[int] = Field(default=None, foreign_key="user.id")
    created_at: datetime = Field(default_factory=now)


class LegalArticle(SQLModel, table=True):
    """One article of a LegalDoc, so an answer can cite text + article + version + link (BF02)."""
    __table_args__ = (UniqueConstraint("legal_doc_id", "number", name="one_article_number_per_doc"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    legal_doc_id: int = Field(foreign_key="legaldoc.id", index=True)
    number: str                                      # "72", "104", "7-2"
    title: Optional[str] = None
    text: str
    page: Optional[int] = None
    position: int = 0                                # order in the document


# ============================================================
# Chat (BF01 - BF03)
# ============================================================
class ChatMessage(SQLModel, table=True):
    """One question and its answer. Unanswered questions are listed for the Super Admin."""
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    conversation: str = Field(index=True)            # groups the messages of one chat
    question: str
    answer: str = ""
    language: str = ""                               # "ar", "fr", "tn" (derja), "en"
    sources: list = Field(default_factory=list, sa_column=Column(JSON))   # [{"doc", "article", "version", "url"}]
    answered: bool = True                            # False = no validated source found
    useful: Optional[bool] = None                    # user feedback
    model: str = ""
    created_at: datetime = Field(default_factory=now)


# ============================================================
# Audit trail: every important action, forever
# ============================================================
class AuditLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: Optional[int] = Field(default=None, foreign_key="user.id")   # None = the system / AI
    action: str                                      # "declaration.approve", "tender.import"...
    entity: str                                      # "Declaration", "Tender"...
    entity_id: Optional[int] = None
    before: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    after: Optional[dict] = Field(default=None, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=now)
