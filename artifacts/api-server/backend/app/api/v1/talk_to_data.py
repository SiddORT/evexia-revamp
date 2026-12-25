"""Talk to Data chats for permitted staff; the usage log has its own grant."""
import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.api.deps import current_identity, workspace_router
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.services import talk_to_data as service

_USE = (("talk_to_data", "use"),)
_LOG = (("talk_to_data_log", "view"),)
router = APIRouter(prefix="/admin/talk-to-data", tags=["Talk to Data"], dependencies=[Depends(workspace_router(
    {**{name: _USE for name in ("status", "chats", "chat", "ask", "archive", "delete")},
     "log": _LOG, "log_users": _LOG}))])


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    chat_id: uuid.UUID | None = None
    question: str = Field(min_length=1, max_length=service.MAX_QUESTION)


class Archive(BaseModel):
    model_config = ConfigDict(extra="forbid")
    archived: bool


@router.get("/status", operation_id="talkToDataStatus")
def status(actor=Depends(current_identity), db: Session = Depends(get_db),
           settings: Settings = Depends(get_settings)):
    return service.status(db, actor, settings)


@router.get("/chats", operation_id="listTalkToDataChats")
def chats(archived: bool = False, offset: int = Query(0, ge=0, le=10000), limit: int = Query(25, ge=1, le=50),
          actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.chats(db, actor, archived=archived, offset=offset, limit=limit)


@router.get("/chats/{chat_id}", operation_id="getTalkToDataChat")
def chat(chat_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.chat(db, actor, chat_id)


@router.post("/questions", operation_id="askTalkToData")
def ask(body: Question, request: Request, actor=Depends(current_identity), db: Session = Depends(get_db),
        settings: Settings = Depends(get_settings)):
    return service.ask(db, actor, settings, body.chat_id, body.question, request.state.request_id)


@router.post("/chats/{chat_id}/archive", operation_id="archiveTalkToDataChat")
def archive(chat_id: uuid.UUID, body: Archive, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.archive(db, actor, chat_id, body.archived)


@router.post("/chats/{chat_id}/delete", operation_id="deleteTalkToDataChat")
def delete(chat_id: uuid.UUID, actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.delete(db, actor, chat_id)


@router.get("/log", operation_id="talkToDataUsageLog")
def log(user_id: uuid.UUID | None = None, date_from: date | None = None, date_to: date | None = None,
        outcome: Literal["answered", "failed"] | None = None, deleted: bool | None = None,
        offset: int = Query(0, ge=0, le=1000000), limit: int = Query(25, ge=1, le=100),
        actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.usage_log(db, actor, user_id=user_id, date_from=date_from, date_to=date_to,
                             outcome=outcome, deleted=deleted, offset=offset, limit=limit)


@router.get("/log/users", operation_id="talkToDataLogUsers")
def log_users(actor=Depends(current_identity), db: Session = Depends(get_db)):
    return service.log_users(db, actor)
