"""Read-only Doctor Dashboard summaries over saved, currently scoped records."""
from collections import Counter
from datetime import date, datetime, time, timedelta
from sqlalchemy import case, cast, Date, func, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.db.allergy_schedule_models import AllergyAppointment as Appointment
from app.db.followup_models import DoctorFollowUp as FollowUp, DoctorPatientEngagement as Engagement
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.db.kits_models import KitsOrder
from app.db.lupin_models import LupinOrder
from app.db.patient_models import PatientDirectory as Patient
from app.db.spt_models import SptOrder
from app.services import allergy_schedules, doctor_patients, directory_runtime as encrypted, mrs
from app.services.allergy_schedule_contract import IST
from app.services.file_policy import FileError

PERIOD_DAYS = {"30d": 30, "3m": 90, "12m": 365}
PERIOD_LABELS = {"30d": "Last 30 days", "3m": "Last 3 months (90 days)", "12m": "Last 12 months (365 days)"}
DAILY_BUCKET_MAX_DAYS = 45
MAX_CUSTOM_DAYS = 1096
MIN_CUSTOM_DATE = date(1900, 1, 1)
AGE_BUCKETS = ("0-17", "18-29", "30-44", "45-59", "60+", "unknown")
GENDER_BUCKETS = ("male", "female", "other", "prefer not to say", "unknown")
FOLLOWUP_STATUSES = ("Scheduled", "Completed", "Cancelled", "Missed")
DETAIL_LIMIT = 50
DEMOGRAPHIC_LIMIT = 10000


def fail(message, status=409, code="doctor_dashboard_unavailable"):
    raise FileError(status, code, message)


def transaction(db, work):
    try:
        db.execute(text("SET LOCAL lock_timeout='5s'"))
        db.execute(text("SET LOCAL statement_timeout='10s'"))
        return work()
    except SQLAlchemyError:
        db.rollback()
        fail("Dashboard data is unavailable. Retry explicitly.", 503, "doctor_dashboard_storage")
    except Exception:
        db.rollback()
        raise


def today_ist():
    from app.core.security import utcnow
    return utcnow().astimezone(IST).date()


def period_bounds(key, today, start_date=None, end_date=None):
    if key == "custom":
        if start_date is None or end_date is None:
            fail("Choose both a start date and an end date for a custom range.", 422, "doctor_dashboard_period")
        if start_date < MIN_CUSTOM_DATE:
            fail("Choose a start date on or after 1900-01-01.", 422, "doctor_dashboard_period")
        if start_date > end_date:
            fail("Start date must be on or before the end date.", 422, "doctor_dashboard_period")
        if end_date > today:
            fail("End date cannot be in the future.", 422, "doctor_dashboard_period")
        days = (end_date - start_date).days + 1
        if days > MAX_CUSTOM_DAYS:
            fail("Custom range cannot exceed 3 years (1,096 days).", 422, "doctor_dashboard_period")
        return dict(
            key="custom",
            label=f"Custom ({days} {'day' if days == 1 else 'days'})",
            start=start_date,
            end=end_date + timedelta(days=1),
            previousStart=start_date - timedelta(days=days),
            previousEnd=start_date,
        )
    if start_date is not None or end_date is not None:
        fail("Custom start and end dates are only used with the custom period.", 422, "doctor_dashboard_period")
    days = PERIOD_DAYS.get(key)
    if days is None:
        fail("Choose a supported Dashboard period.", 422, "doctor_dashboard_period")
    start = today - timedelta(days=days - 1)
    return dict(
        key=key,
        label=PERIOD_LABELS[key],
        start=start,
        end=today + timedelta(days=1),
        previousStart=start - timedelta(days=days),
        previousEnd=start,
    )


def assigned(current):
    return Patient.doctorId == current.doctor.id, Patient.deleted_at.is_(None)


def month_floor(value):
    return value.replace(day=1)


def advance_month(value):
    return value.replace(year=value.year + (value.month == 12), month=1 if value.month == 12 else value.month + 1, day=1)


def is_daily_granularity(start, end, key):
    if key == "30d":
        return True
    if key in ("3m", "12m"):
        return False
    return (end - start).days <= DAILY_BUCKET_MAX_DAYS


def make_buckets(start, end, key):
    if is_daily_granularity(start, end, key):
        cursor = start
        result = []
        while cursor < end:
            result.append((cursor, cursor + timedelta(days=1)))
            cursor += timedelta(days=1)
        return result
    cursor = month_floor(start)
    result = []
    while cursor < end:
        result.append((max(cursor, start), min(advance_month(cursor), end)))
        cursor = advance_month(cursor)
    return result


def label_bucket(start, daily):
    return start.strftime("%d %b") if daily else start.strftime("%b %Y")


def date_start(value):
    return datetime.combine(value, time.min, tzinfo=IST)


def series_from_counts(buckets, counts, daily):
    return [dict(label=label_bucket(start, daily), start=start, end=end,
                 count=counts.get(start, 0)) for start, end in buckets]


def counts_by_bucket(buckets, daily_counts):
    return {
        start: sum(count for day, count in daily_counts.items() if start <= day < end)
        for start, end in buckets
    }


def safe_section(db, work, unavailable):
    try:
        with db.begin_nested():
            return work()
    except (SQLAlchemyError, allergy_schedules.SchedulingUnavailable, encrypted.DirectoryCryptoError, ValueError):
        return unavailable


def count_patients(db, current):
    return db.scalar(select(func.count()).select_from(Patient).where(*assigned(current))) or 0


def registration_data(db, current, bounds, key):
    daily = is_daily_granularity(bounds["start"], bounds["end"], key)
    buckets = make_buckets(bounds["start"], bounds["end"], key)
    previous = make_buckets(bounds["previousStart"], bounds["previousEnd"], key)
    ranges = [(bounds["start"], bounds["end"]), (bounds["previousStart"], bounds["previousEnd"])]
    groups = []
    for start, end in ranges:
        rows = db.execute(select(
            cast(func.timezone("Asia/Kolkata", Patient.created_at), Date).label("registered_on"),
            func.count(),
        ).where(
            *assigned(current),
            Patient.created_at >= date_start(start),
            Patient.created_at < date_start(end),
        ).group_by("registered_on")).all()
        groups.append({row.registered_on: row[1] for row in rows})
    now_series = series_from_counts(buckets, counts_by_bucket(buckets, groups[0]), daily)
    previous_series = series_from_counts(previous, counts_by_bucket(previous, groups[1]), daily)
    return dict(
        availability=dict(available=True),
        summary=dict(available=True, current=sum(row["count"] for row in now_series),
                     previous=sum(row["count"] for row in previous_series)),
        data=dict(current=now_series, previous=previous_series),
    )


def response_counts(db, current, today):
    bucket = case(
        (Engagement.last_response_date.is_(None), "unrecorded"),
        (Engagement.not_responding_at.is_not(None), "notResponding"),
        (Engagement.last_response_date < today - timedelta(days=28), "atRisk"),
        else_="responding",
    )
    rows = db.execute(select(bucket, func.count()).select_from(Patient).outerjoin(
        Engagement,
        (Engagement.patient_id == Patient.id) & (Engagement.doctor_id == current.doctor.id),
    ).where(*assigned(current)).group_by(bucket)).all()
    counts = {name: count for name, count in rows}
    values = {name: counts.get(name, 0) for name in ("responding", "atRisk", "notResponding", "unrecorded")}
    return dict(availability=dict(available=True), summary=dict(available=True, **values),
                data=dict(available=True, **values))


def followup_data(db, current, bounds):
    statuses = FOLLOWUP_STATUSES
    result = []
    total_now = total_previous = 0
    for start, end in ((bounds["start"], bounds["end"]),
                       (bounds["previousStart"], bounds["previousEnd"])):
        rows = db.execute(select(FollowUp.status, func.count()).join(
            Patient, Patient.id == FollowUp.patient_id,
        ).where(
            FollowUp.creator_id == current.user.id,
            FollowUp.doctor_id == current.doctor.id,
            *assigned(current),
            FollowUp.followup_date >= start,
            FollowUp.followup_date < end,
        ).group_by(FollowUp.status)).all()
        counts = {status: 0 for status in statuses}
        counts.update({status: count for status, count in rows if status in counts})
        result.append([dict(status=status, count=counts[status]) for status in statuses])
    total_now = sum(item["count"] for item in result[0])
    total_previous = sum(item["count"] for item in result[1])
    return dict(
        availability=dict(available=True),
        summary=dict(available=True, current=total_now, previous=total_previous),
        data=dict(current=result[0], previous=result[1]),
    )


def allergy_data(db, current, bounds, key):
    allergy_schedules.ready(db)
    daily = is_daily_granularity(bounds["start"], bounds["end"], key)
    buckets = make_buckets(bounds["start"], bounds["end"], key)
    previous = make_buckets(bounds["previousStart"], bounds["previousEnd"], key)
    result = []
    for start, end in ((bounds["start"], bounds["end"]),
                       (bounds["previousStart"], bounds["previousEnd"])):
        start_dt, end_dt = date_start(start), date_start(end)
        local_date = cast(func.timezone("Asia/Kolkata", Appointment.scheduled_at), Date)
        rows = db.execute(select(local_date, func.count()).join(
            Patient, Patient.id == Appointment.patient_id,
        ).where(
            *allergy_schedules.scope(current),
            *assigned(current),
            Appointment.scheduled_at >= start_dt,
            Appointment.scheduled_at < end_dt,
        ).group_by(local_date)).all()
        result.append({row[0]: row[1] for row in rows})
    now_series = series_from_counts(buckets, counts_by_bucket(buckets, result[0]), daily)
    previous_series = series_from_counts(previous, counts_by_bucket(previous, result[1]), daily)
    return dict(
        availability=dict(available=True),
        summary=dict(available=True, current=sum(row["count"] for row in now_series),
                     previous=sum(row["count"] for row in previous_series)),
        data=dict(current=now_series, previous=previous_series),
    )


def order_data(db, current, bounds):
    order_models = (
        ("Immunotherapy", ImmunotherapyOrder),
        ("Kits & consumables", KitsOrder),
        ("SPT", SptOrder),
        ("Lupin", LupinOrder),
    )
    counts_by_period = []
    for start, end in ((bounds["start"], bounds["end"]),
                       (bounds["previousStart"], bounds["previousEnd"])):
        counts = []
        for _, model in order_models:
            clauses = [
                model.doctor_id == current.doctor.id,
                model.date >= start,
                model.date < end,
            ]
            if hasattr(model, "status"):
                clauses.append(model.status != "Draft")
            counts.append(db.scalar(select(func.count()).select_from(model).where(*clauses)) or 0)
        counts_by_period.append(counts)
    current_counts, previous_counts = counts_by_period
    return dict(
        availability=dict(available=True),
        summary=dict(available=True, current=sum(current_counts), previous=sum(previous_counts)),
        data=[dict(type=order_models[i][0], count=current_counts[i]) for i in range(len(order_models))],
    )


def age_bucket(value, today):
    if value is None:
        return "unknown"
    if isinstance(value, str):
        value = date.fromisoformat(value[:10])
    age = today.year - value.year - ((today.month, today.day) < (value.month, value.day))
    return "0-17" if age < 18 else "18-29" if age < 30 else "30-44" if age < 45 else "45-59" if age < 60 else "60+"


def demographic_data(db, current, today):
    total = count_patients(db, current)
    if total > DEMOGRAPHIC_LIMIT:
        return dict(availability=dict(available=False, reason="The assigned directory exceeds the safe summary limit."),
                    data=dict(age=[], gender=[]))
    rows = db.execute(select(
        Patient.id,
        Patient.dateOfBirth_ciphertext,
        Patient.gender_ciphertext,
    ).where(*assigned(current)).order_by(Patient.id).limit(DEMOGRAPHIC_LIMIT + 1)).all()
    if len(rows) > DEMOGRAPHIC_LIMIT:
        return dict(availability=dict(available=False, reason="The assigned directory exceeds the safe summary limit."),
                    data=dict(age=[], gender=[]))
    ages, genders = Counter(), Counter()
    with encrypted.crypto_scope(db) as keys:
        for patient_id, dob_ciphertext, gender_ciphertext in rows:
            dob = keys.decrypt("patient_directory", patient_id, "dateOfBirth", dob_ciphertext)
            gender = keys.decrypt("patient_directory", patient_id, "gender", gender_ciphertext)
            ages[age_bucket(dob, today)] += 1
            normalized = (gender or "").strip().lower()
            genders[normalized if normalized in GENDER_BUCKETS[:-1] else "unknown"] += 1
    return dict(
        availability=dict(available=True),
        data=dict(
            age=[dict(bucket=bucket, count=ages[bucket]) for bucket in AGE_BUCKETS],
            gender=[dict(bucket=bucket, count=genders[bucket]) for bucket in GENDER_BUCKETS],
        ),
    )


def unavailable_comparison(reason):
    return dict(availability=dict(available=False, reason=reason),
                summary=dict(available=False, current=None, previous=None), data=None)


def report(db, actor, key, start_date=None, end_date=None):
    current = doctor_patients.authorize(db, actor)
    mrs.graph_lock(db)
    today = today_ist()
    bounds = period_bounds(key, today, start_date, end_date)
    patient_total = safe_section(db, lambda: count_patients(db, current), None)
    registration = safe_section(
        db, lambda: registration_data(db, current, bounds, key),
        unavailable_comparison("Patient registration history is unavailable."),
    )
    response = safe_section(
        db, lambda: response_counts(db, current, today),
        dict(availability=dict(available=False, reason="Patient response history is unavailable."),
             summary=dict(available=False, responding=None, atRisk=None, notResponding=None, unrecorded=None),
             data=None),
    )
    followups = safe_section(
        db, lambda: followup_data(db, current, bounds),
        unavailable_comparison("Saved follow-up history is unavailable."),
    )
    allergy = safe_section(
        db, lambda: allergy_data(db, current, bounds, key),
        unavailable_comparison("Allergy-test scheduling data is unavailable."),
    )
    demographics = safe_section(
        db, lambda: demographic_data(db, current, today),
        dict(availability=dict(available=False, reason="Patient demographics are unavailable."),
             data=dict(age=[], gender=[])),
    )
    orders = safe_section(
        db, lambda: order_data(db, current, bounds),
        unavailable_comparison("Saved order counts are unavailable."),
    )

    current_response = response["summary"]
    registration_summary = registration["summary"]
    followup_summary = followups["summary"]
    allergy_summary = allergy["summary"]
    order_summary = orders["summary"]
    return dict(
        period=bounds,
        coverage=dict(
            registrations=registration["availability"],
            response=response["availability"],
            followUps=followups["availability"],
            allergyTests=allergy["availability"],
            demographics=demographics["availability"],
            orders=orders["availability"],
        ),
        summary=dict(
            currentPatients=dict(available=patient_total is not None, count=patient_total),
            registrations=registration_summary,
            responseHealth=current_response,
            followUps=followup_summary,
            allergyTests=allergy_summary,
            orders=order_summary,
        ),
        registrations=registration["data"] or dict(current=[], previous=[]),
        followUpOutcomes=followups["data"] or dict(current=[], previous=[]),
        allergyActivity=allergy["data"] or dict(current=[], previous=[]),
        responseHealth=response["data"] or dict(
            available=False, responding=None, atRisk=None, notResponding=None, unrecorded=None,
        ),
        demographics=demographics["data"],
        ordersByType=orders["data"] or [],
    )


def patient_record(keys, patient_id, code, name_ciphertext):
    return dict(
        patientId=patient_id,
        patientCode=code,
        patientName=keys.decrypt("patient_directory", patient_id, "name", name_ciphertext),
    )


def detail_fail():
    fail("This Dashboard detail is unavailable for your current assignment.", 404,
         "doctor_dashboard_detail_unavailable")


def registration_detail(db, current, keys, bounds, period_key, bucket):
    try:
        start = date.fromisoformat(bucket)
    except (TypeError, ValueError):
        detail_fail()
    if start < bounds["start"] or start >= bounds["end"]:
        detail_fail()
    bucket_range = next(((left, right) for left, right in make_buckets(
        bounds["start"], bounds["end"], period_key) if left == start), None)
    if bucket_range is None:
        detail_fail()
    start, end = bucket_range
    rows = db.execute(select(Patient.id, Patient.code, Patient.name_ciphertext).where(
        *assigned(current),
        Patient.created_at >= date_start(start),
        Patient.created_at < date_start(end),
    ).order_by(Patient.created_at, Patient.id).limit(DETAIL_LIMIT + 1)).all()
    return [patient_record(keys, *row) | {"date": start} for row in rows]


def response_detail(db, current, keys, today, bucket):
    if bucket not in {"responding", "atRisk", "notResponding", "unrecorded"}:
        detail_fail()
    if bucket == "unrecorded":
        condition = Engagement.last_response_date.is_(None)
    elif bucket == "notResponding":
        condition = Engagement.not_responding_at.is_not(None)
    elif bucket == "atRisk":
        condition = (Engagement.not_responding_at.is_(None)
                     & Engagement.last_response_date < today - timedelta(days=28))
    else:
        condition = (Engagement.not_responding_at.is_(None)
                     & Engagement.last_response_date >= today - timedelta(days=28))
    rows = db.execute(select(
        Patient.id, Patient.code, Patient.name_ciphertext,
    ).outerjoin(
        Engagement,
        (Engagement.patient_id == Patient.id) & (Engagement.doctor_id == current.doctor.id),
    ).where(*assigned(current), condition).order_by(Patient.code, Patient.id).limit(DETAIL_LIMIT + 1)).all()
    return [patient_record(keys, *row) for row in rows]


def demographic_detail(db, current, keys, today, kind, bucket):
    valid = AGE_BUCKETS if kind == "age" else GENDER_BUCKETS
    if bucket not in valid:
        detail_fail()
    rows = db.execute(select(
        Patient.id, Patient.code, Patient.name_ciphertext,
        Patient.dateOfBirth_ciphertext, Patient.gender_ciphertext,
    ).where(*assigned(current)).order_by(Patient.code, Patient.id).limit(DEMOGRAPHIC_LIMIT + 1)).all()
    if len(rows) > DEMOGRAPHIC_LIMIT:
        fail("The assigned directory exceeds the safe detail limit.", 422, "doctor_dashboard_detail_limit")
    result = []
    for patient_id, code, name_ciphertext, dob_ciphertext, gender_ciphertext in rows:
        name = keys.decrypt("patient_directory", patient_id, "name", name_ciphertext)
        if kind == "age":
            value = age_bucket(keys.decrypt("patient_directory", patient_id, "dateOfBirth", dob_ciphertext), today)
        else:
            gender = (keys.decrypt("patient_directory", patient_id, "gender", gender_ciphertext) or "").strip().lower()
            value = gender if gender in GENDER_BUCKETS[:-1] else "unknown"
        if value == bucket:
            result.append(dict(patientId=patient_id, patientCode=code, patientName=name))
            if len(result) > DETAIL_LIMIT:
                break
    return result


def followup_detail(db, current, keys, bounds, bucket):
    if bucket not in FOLLOWUP_STATUSES:
        detail_fail()
    rows = db.execute(select(
        FollowUp.id, FollowUp.patient_id, Patient.code, Patient.name_ciphertext,
        FollowUp.followup_date, FollowUp.followup_time, FollowUp.status, FollowUp.followup_type,
    ).join(Patient, Patient.id == FollowUp.patient_id).where(
        FollowUp.creator_id == current.user.id,
        FollowUp.doctor_id == current.doctor.id,
        *assigned(current),
        FollowUp.followup_date >= bounds["start"],
        FollowUp.followup_date < bounds["end"],
        FollowUp.status == bucket,
    ).order_by(FollowUp.followup_date, FollowUp.followup_time, FollowUp.id).limit(DETAIL_LIMIT + 1)).all()
    return [dict(
        id=row.id, patientId=row.patient_id, patientCode=row.code,
        patientName=keys.decrypt("patient_directory", row.patient_id, "name", row.name_ciphertext),
        date=row.followup_date, time=row.followup_time, status=row.status, type=row.followup_type,
    ) for row in rows]


def allergy_detail(db, current, keys, bounds, period_key, bucket):
    try:
        start = date.fromisoformat(bucket)
    except (TypeError, ValueError):
        detail_fail()
    if start < bounds["start"] or start >= bounds["end"]:
        detail_fail()
    bucket_range = next(((left, right) for left, right in make_buckets(
        bounds["start"], bounds["end"], period_key) if left == start), None)
    if bucket_range is None:
        detail_fail()
    start, end = bucket_range
    allergy_schedules.ready(db)
    rows = db.execute(select(
        Appointment.id, Appointment.patient_id, Patient.code, Patient.name_ciphertext,
        Appointment.scheduled_at, Appointment.status,
    ).join(Patient, Patient.id == Appointment.patient_id).where(
        *allergy_schedules.scope(current),
        *assigned(current),
        Appointment.scheduled_at >= date_start(start),
        Appointment.scheduled_at < date_start(end),
    ).order_by(Appointment.scheduled_at, Appointment.id).limit(DETAIL_LIMIT + 1)).all()
    result = []
    for row in rows:
        local = row.scheduled_at.astimezone(IST)
        result.append(dict(
            id=row.id, patientId=row.patient_id, patientCode=row.code,
            patientName=keys.decrypt("patient_directory", row.patient_id, "name", row.name_ciphertext),
            date=local.date(), time=local.strftime("%H:%M"), status=row.status,
        ))
    return result


def details(db, actor, period_key, kind, bucket, start_date=None, end_date=None):
    if kind not in {"registrations", "response", "followUps", "allergyTests", "age", "gender"}:
        fail("Choose a supported Dashboard detail.", 422, "doctor_dashboard_detail_kind")
    current = doctor_patients.authorize(db, actor)
    mrs.graph_lock(db)
    today = today_ist()
    bounds = period_bounds(period_key, today, start_date, end_date)
    with encrypted.crypto_scope(db) as keys:
        if kind == "registrations":
            rows = registration_detail(db, current, keys, bounds, period_key, bucket)
        elif kind == "response":
            rows = response_detail(db, current, keys, today, bucket)
        elif kind == "followUps":
            rows = followup_detail(db, current, keys, bounds, bucket)
        elif kind == "allergyTests":
            rows = allergy_detail(db, current, keys, bounds, period_key, bucket)
        else:
            rows = demographic_detail(db, current, keys, today, kind, bucket)
    result = rows[:DETAIL_LIMIT]
    db.commit()
    return dict(kind=kind, bucket=bucket, items=result, hasMore=len(rows) > DETAIL_LIMIT)
