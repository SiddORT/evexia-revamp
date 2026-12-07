import uuid
from typing import Literal
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session
from app.api.deps import master_router
from app.db.session import get_db
from app.schemas.episodes import SymptomCreate, SymptomEdit, SymptomRecord, SymptomPage
from app.services import symptoms


def private_response(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(prefix="/admin/symptoms", tags=["Symptoms Master"], dependencies=[Depends(private_response)])
manager = master_router("symptom")


@router.get("", response_model=SymptomPage, operation_id="listSymptomsMaster")
def listing(query: str = Query("", max_length=200), status: Literal["All", "Active", "Inactive"] = "All",
            limit: int = Query(25, ge=1, le=100), offset: int = Query(0, ge=0, le=1000000),
            actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.listing(db, actor, query, status, limit, offset))


@router.post("", response_model=SymptomRecord, status_code=201, operation_id="createSymptom")
def create(body: SymptomCreate, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.save(db, actor, body))


@router.post("/{record_id}/edit", response_model=SymptomRecord, operation_id="editSymptom")
def edit(record_id: uuid.UUID, body: SymptomEdit, actor=Depends(manager), db: Session = Depends(get_db)):
    return symptoms.transaction(db, lambda: symptoms.save(db, actor, body, record_id))
