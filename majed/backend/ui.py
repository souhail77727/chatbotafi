"""Small display helpers shared by app.py and followup_pages.py."""
from datetime import date
from pathlib import Path
from typing import Optional

import pandas as pd
import streamlit as st
from sqlmodel import Session

import workflow as wf
from models import TUNIS, Amendment, Contract, EventType, Payment, Reception, Tender, User, now

FILE_TYPES = sorted(ext.lstrip(".") for ext in wf.ALLOWED_FILES)


def fmt(moment) -> str:
    """Date + time, in Tunisian time."""
    return moment.astimezone(TUNIS).strftime("%d/%m/%Y %H:%M") if moment else "-"


def day(value: Optional[date]) -> str:
    return value.strftime("%d/%m/%Y") if value else "-"


def days_text(deadline: date) -> str:
    left = (deadline - now().date()).days
    if left > 0:
        return f"{left} days left"
    return "due today" if left == 0 else f"{-left} days late"


def name_of(s: Session, user_id) -> str:
    user = s.get(User, user_id) if user_id else None
    return user.full_name if user else "system"


def money(value: Optional[float]) -> str:
    return "-" if value is None else f"{value:,.3f} DT"


def event_label(event_type: EventType) -> str:
    return event_type.value.replace("_", " ").capitalize()


def scope_text(s: Session, tender_id=None, contract_id=None, entity=None, entity_id=None) -> str:
    """'Contract 02/2026 · Statement n° 1' and the like."""
    if contract_id:
        contract = s.get(Contract, contract_id)
        text = f"Contract {contract.ref}" if contract else f"Contract {contract_id}"
    elif tender_id:
        tender = s.get(Tender, tender_id)
        text = f"Tender {tender.ref}" if tender else f"Tender {tender_id}"
    else:
        text = "-"
    if entity == "Payment" and (p := s.get(Payment, entity_id)):
        text += f" · statement n° {p.number}"
    elif entity == "Amendment" and (a := s.get(Amendment, entity_id)):
        text += f" · amendment n° {a.number}"
    elif entity == "Reception" and (r := s.get(Reception, entity_id)):
        text += f" · {r.kind.value.lower()} reception"
    return text


def act(steps, done: str) -> None:
    """Run workflow call(s), keep the result message for the next page load, reload the page.
    `steps` is a function without arguments. If it returns a list of strings, they are shown too."""
    try:
        result = steps()
        extra = result if isinstance(result, list) else []
        st.session_state["flash"] = ("success", "  \n".join([done, *extra]))
    except wf.WorkflowError as error:          # a refused action: show why, never a stack trace
        st.session_state["flash"] = ("error", str(error))
    st.rerun()


def show_flash() -> None:
    if "flash" in st.session_state:
        kind, message = st.session_state.pop("flash")
        (st.success if kind == "success" else st.error)(message)


def table(rows: list[dict]) -> None:
    if rows:
        st.dataframe(pd.DataFrame(rows), hide_index=True)
    else:
        st.caption("Nothing here.")


def as_file(uploaded) -> Optional[tuple[str, bytes]]:
    """Streamlit upload -> (name, bytes) for the backend."""
    return (uploaded.name, uploaded.getvalue()) if uploaded else None


def download(path: Optional[str], label: str, key: str) -> None:
    if path and Path(path).exists():
        st.download_button(label, Path(path).read_bytes(), file_name=Path(path).name.split("_", 1)[-1],
                           key=key, icon=":material/attach_file:", on_click="ignore")
