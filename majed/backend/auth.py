"""MAJED - accounts: password hashing, login, and user management (Super Admin only).

Passwords are never stored. We store a salted PBKDF2 hash (Python standard library, no extra package):
    "pbkdf2_sha256$200000$<salt>$<hash>"
To check a password we hash it again with the same salt and compare.
"""
import hashlib
import hmac
import secrets
from typing import Optional

from sqlmodel import Session, select

from models import AuditLog, Role, User
from workflow import NotAllowed, NotFound, WorkflowError, _refuse

ITERATIONS = 200_000
MIN_PASSWORD = 8


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), ITERATIONS).hex()
    return f"pbkdf2_sha256${ITERATIONS}${salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, iterations, salt, digest = stored.split("$")
        test = hashlib.pbkdf2_hmac("sha256", password.encode(), bytes.fromhex(salt), int(iterations)).hex()
    except ValueError:
        return False
    return algo == "pbkdf2_sha256" and hmac.compare_digest(test, digest)


def login(session: Session, username: str, password: str) -> Optional[User]:
    """The user if the login is right, else None. Same answer for every kind of failure
    (unknown user, wrong password, disabled account): we never tell an attacker which one."""
    name = username.strip().lower()
    user = session.exec(select(User).where(User.username == name)).first()
    if user is None or not user.active or not verify_password(password, user.password_hash):
        session.add(AuditLog(user_id=user.id if user else None, action="refused.login", entity="User",
                             entity_id=user.id if user else None, after={"username": name[:50]}))
        session.commit()
        return None
    session.add(AuditLog(user_id=user.id, action="auth.login", entity="User", entity_id=user.id))
    session.commit()
    return user


def _require_super_admin(session: Session, admin: User, action: str) -> None:
    if not admin.active or admin.role != Role.SUPER_ADMIN:
        _refuse(session, admin, action, NotAllowed("Only SUPER_ADMIN can manage accounts."), entity="User")


def create_user(session: Session, admin: User, username: str, full_name: str, password: str,
                role: Role) -> User:
    _require_super_admin(session, admin, "user.create")
    name = username.strip().lower()
    if not name or not full_name.strip():
        _refuse(session, admin, "user.create", WorkflowError("Username and full name are required."), entity="User")
    if len(password) < MIN_PASSWORD:
        _refuse(session, admin, "user.create",
                WorkflowError(f"The password needs at least {MIN_PASSWORD} characters."), entity="User")
    if session.exec(select(User).where(User.username == name)).first():
        _refuse(session, admin, "user.create", WorkflowError(f"Username '{name}' already exists."), entity="User")

    user = User(username=name, full_name=full_name.strip(), password_hash=hash_password(password), role=role)
    session.add(user)
    session.flush()
    session.add(AuditLog(user_id=admin.id, action="user.create", entity="User", entity_id=user.id,
                         after={"username": name, "role": role.value}))
    session.commit()
    return user


def set_active(session: Session, admin: User, user_id: int, active: bool) -> User:
    """Disable or enable an account. Nothing is deleted: the history stays readable."""
    _require_super_admin(session, admin, "user.set_active")
    user = session.get(User, user_id)
    if user is None:
        raise NotFound(f"User {user_id} does not exist.")
    if user.id == admin.id and not active:
        _refuse(session, admin, "user.set_active", NotAllowed("You cannot disable your own account."),
                user.id, entity="User")
    before = user.active
    user.active = active
    session.add(user)
    session.add(AuditLog(user_id=admin.id, action="user.set_active", entity="User", entity_id=user.id,
                         before={"active": before}, after={"active": active}))
    session.commit()
    return user
