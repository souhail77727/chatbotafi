"""The database: one SQLite file next to this code. create_db() makes all the tables."""
from pathlib import Path

from sqlalchemy import inspect
from sqlmodel import Session, SQLModel, create_engine

import models  # noqa: F401  (importing registers every table class)

DB_FILE = Path(__file__).resolve().parent / "majed.db"
engine = create_engine(f"sqlite:///{DB_FILE}", connect_args={"check_same_thread": False})


def create_db():
    SQLModel.metadata.create_all(engine)
    check_columns()


def check_columns():
    """create_all() adds NEW tables but never changes EXISTING ones.
    If models.py got new columns, stop with a clear message instead of a strange SQL error later."""
    inspector = inspect(engine)
    for table in SQLModel.metadata.sorted_tables:
        have = {column["name"] for column in inspector.get_columns(table.name)}
        missing = [column.name for column in table.columns if column.name not in have]
        if missing:
            raise RuntimeError(f"majed.db is older than models.py (table '{table.name}' has no "
                               f"{', '.join(missing)}). Stop the app, then run: python seed.py --reset")


def get_session():
    """Used by FastAPI later: one session per request."""
    with Session(engine) as session:
        yield session
