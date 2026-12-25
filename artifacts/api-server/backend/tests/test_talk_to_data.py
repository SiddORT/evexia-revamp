"""Talk to Data with a simulated AI service (disposable PostgreSQL only).

Run: EVEXIA_ELIGIBILITY_DISPOSABLE=approved-private-fixture \\
     sh scripts/test-api-foundation.sh tests/test_talk_to_data.py
"""
import json
import uuid
from datetime import date
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.main import app
from app.services import admin_dashboard, mr_orders, talk_lookups, talk_provider, talk_to_data
from app.services.auth import revalidate_identity
from app.services.mr_dashboard import begin_snapshot

BASE = "/api/v1/admin/talk-to-data"
ROLES = "/api/v1/admin/roles"
STAFF = "/api/v1/admin/staff"
ORIGIN = {"Origin": "http://testserver"}
PASSWORD = "correct horse battery staple"
KEY = "sk-simulated-never-returned"
FORBIDDEN = ("Patient 0", "Patient 1", "Saved Doctor", "Second financial fixture patient", "9000000091")


class SimulatedAI:
    """Speaks each provider's wire format; asks for `calls`, then answers."""

    def __init__(self):
        self.requests, self.calls, self.fail, self.during = [], [], None, None

    def post(self, url, headers, body, timeout):
        self.requests.append(json.loads(json.dumps(dict(url=url, headers=headers, body=body))))
        if self.fail:
            raise talk_provider.ProviderError(self.fail, 500)
        openai = url == talk_provider.OPENAI_URL
        items = body["input"] if openai else body["messages"]
        last = items[-1]
        answered = (last.get("type") == "function_call_output" if openai
                    else isinstance(last.get("content"), list))
        if self.calls and not answered:
            if openai:
                return dict(output=[dict(type="function_call", call_id=f"c{i}", name=name,
                                         arguments=json.dumps(args)) for i, (name, args) in enumerate(self.calls)])
            return dict(content=[dict(type="tool_use", id=f"c{i}", name=name, input=args)
                                 for i, (name, args) in enumerate(self.calls)])
        if self.during:
            self.during()
        reply = "Here are the saved figures."
        if openai:
            return dict(output=[dict(type="message", content=[dict(type="output_text", text=reply)])])
        return dict(content=[dict(type="text", text=reply)])

    def results(self):
        """Every lookup result that left the system."""
        found = []
        for request in self.requests:
            for item in request["body"].get("input", []) + request["body"].get("messages", []):
                if item.get("type") == "function_call_output":
                    found.append(item["output"])
                elif isinstance(item.get("content"), list):
                    found += [b["content"] for b in item["content"] if b.get("type") == "tool_result"]
        return found


def configure(monkeypatch, provider="openai", key=KEY, limit=100):
    settings = get_settings()
    monkeypatch.setattr(settings, "talk_to_data_provider", provider)
    monkeypatch.setattr(settings, "talk_to_data_api_key", SecretStr(key) if key else None)
    monkeypatch.setattr(settings, "talk_to_data_daily_limit", limit)


@pytest.fixture
def ai(monkeypatch):
    service = SimulatedAI()
    monkeypatch.setattr(talk_provider, "post", service.post)
    return service


@pytest.fixture
def world(financial_store, monkeypatch):
    """Real sessions, real login and real revalidation over the order fixtures."""
    store = financial_store
    monkeypatch.setattr(mr_orders, "revalidate_identity", revalidate_identity)
    with store.engine.begin() as conn:
        conn.execute(text("SET LOCAL session_replication_role = 'replica'"))  # disposable cleanup
        conn.execute(text("DELETE FROM talk_exchanges"))
        conn.execute(text("DELETE FROM talk_chats"))
    configure(monkeypatch, provider=None, key=None)
    with TestClient(app, base_url="http://testserver") as api:
        from test_staff import admin_headers  # existing protected Super Admin
        with Session(store.engine) as db:
            admin, _ = admin_headers(api, db)
        yield api, admin, store


def staff(api, admin, permissions):
    tag = uuid.uuid4().hex[:8]
    role = api.post(ROLES, headers=admin, json={"name": f"Talk {tag}", "description": ""}).json()
    if permissions:
        response = api.post(f"{ROLES}/{role['id']}/permissions", headers=admin,
                            json={"permissions": permissions, "expected_version": role["version"]})
        assert response.status_code == 200, response.text
        role = response.json()
    from test_staff import BODY
    body = {**BODY, "email": f"talk-{tag}@example.com", "employeeCode": "",
            "custom_role_id": role["id"], "initialPassword": PASSWORD}
    created = api.post(STAFF, headers=admin, json=body)
    assert created.status_code == 201, created.text
    record = created.json()["record"]
    response = api.post(f"{STAFF}/{record['id']}/access", headers=admin, json={
        "custom_role_id": role["id"], "workspace_login_enabled": True, "expected_version": record["version"]})
    assert response.status_code == 200, response.text

    def login():
        result = api.post("/api/v1/auth/login", headers=ORIGIN,
                          json={"identifier": body["email"], "password": PASSWORD})
        assert result.status_code == 200, result.text
        return {"Authorization": "Bearer " + result.json()["access_token"]}

    def grant(permissions):
        current = api.get(f"{ROLES}/{role['id']}", headers=admin).json()
        response = api.post(f"{ROLES}/{role['id']}/permissions", headers=admin,
                            json={"permissions": permissions, "expected_version": current["version"]})
        assert response.status_code == 200, response.text
    return login, grant


def ask(api, headers, question="How are sales?", chat_id=None):
    return api.post(f"{BASE}/questions", headers=headers, json={"question": question, "chat_id": chat_id})


def sale(store, kind="lupin", amount="100.00", day=None):
    store.settings("100000000")
    with pytest.MonkeyPatch.context() as patch:  # fixture MR actor has no session
        patch.setattr(mr_orders, "revalidate_identity", lambda db, actor, lock: actor)
        order = store.place(kind, store.body(kind, amount, doctor=store.doctor))
    store.rewrite(kind, order["id"], status="In process", date=day or talk_lookups.today())


def test_no_key_shows_the_exact_message_and_refuses_questions(world, ai, monkeypatch):
    api, admin, _ = world
    for provider, key in ((None, None), ("openai", None), ("openai", "  "), (None, KEY), ("other", KEY)):
        configure(monkeypatch, provider=provider, key=key)
        state = api.get(f"{BASE}/status", headers=admin).json()
        assert state["configured"] is False
        assert state["title"] == "Talk to Data is currently unavailable"
        assert state["message"] == ("The AI service has not yet been configured for this system. Please "
                                    "contact your system administrator to enable this feature.")
        refused = ask(api, admin)
        assert refused.status_code == 503 and refused.json()["error"]["code"] == "talk_unconfigured"
    assert not ai.requests and api.get(f"{BASE}/chats", headers=admin).json()["items"] == []
    configure(monkeypatch)
    response = api.get(f"{BASE}/status", headers=admin)
    assert response.json()["configured"] is True and KEY not in response.text


@pytest.mark.parametrize("provider", ["openai", "anthropic"])
def test_answers_use_dashboard_figures_without_identities(world, ai, monkeypatch, provider):
    api, admin, store = world
    configure(monkeypatch, provider=provider)
    sale(store, "lupin", "100.00")
    sale(store, "kits", "300.00")
    ai.calls = [("sales_summary", {}), ("mr_performance", {}), ("mr_targets", {}),
                ("stock_levels", {}), ("low_stock_alerts", {}), ("expiry_stock", {}),
                ("expiry_stock", {"window": "next_six_months"})]
    response = ask(api, admin)
    assert response.status_code == 200, response.text
    exchange = response.json()["exchanges"][0]
    assert exchange["status"] == "answered" and exchange["answer"] == "Here are the saved figures."
    assert [(x["name"], x["status"], x.get("message")) for x in exchange["lookups"]] == [
        (name, "ok", None) for name, _ in ai.calls]
    start, end = talk_lookups.period_bounds({})
    assert exchange["lookups"][0]["period"] == {"from": start.isoformat(), "to": end.isoformat()}
    assert exchange["lookups"][0]["links"][0]["path"].startswith("/admin?fy=")
    assert ai.requests[0]["url"] == getattr(talk_provider, f"{provider.upper()}_URL")
    assert KEY not in response.text

    dashboard = api.get("/api/v1/admin/dashboard/report", headers=admin).json()
    sent = json.loads(ai.results()[0])["data"]
    assert sent["totals"] == dashboard["totals"] and sent["monthly"] == dashboard["monthly"]
    assert sent["ordersTotal"] == dashboard["orders"]["total"] == 2
    performance = json.loads(ai.results()[1])["data"]
    amount = dashboard["totals"]["totalSales"]["amount"]
    # One MR owns both orders: ranked when the amount is known, otherwise unranked.
    found = performance["items" if amount is not None else "notRanked"]
    assert found[0]["mr"] and found[0]["totalSales"] == amount
    assert all(row["totalSales"] is not None for row in performance["items"])
    everything = json.dumps(ai.requests)
    for value in FORBIDDEN:
        assert value not in everything


def test_permissions_limit_lookups_including_old_chats(world, ai, monkeypatch):
    api, admin, store = world
    configure(monkeypatch)
    sale(store)
    login, grant = staff(api, admin, ["dashboard.view"])
    headers = login()
    assert api.get(f"{BASE}/status", headers=headers).status_code == 403
    assert ask(api, headers).status_code == 403
    grant(["talk_to_data.use", "dashboard.view"])
    headers = login()
    assert api.get(f"{BASE}/status", headers=headers).json()["canViewLog"] is False
    ai.calls = [("sales_summary", {}), ("stock_levels", {}), ("mr_targets", {}), ("mr_performance", {})]
    first = ask(api, headers).json()
    assert [x["status"] for x in first["exchanges"][0]["lookups"]] == ["ok", "denied", "denied", "ok"]
    offered = {t["name"] for t in ai.requests[0]["body"]["tools"]}
    assert offered == {"sales_summary", "mr_performance"}
    assert api.get(f"{BASE}/log", headers=headers).status_code == 403
    assert api.get(f"{BASE}/log/users", headers=headers).status_code == 403

    grant(["talk_to_data.use", "stock_status.view"])
    headers = login()
    reopened = api.get(f"{BASE}/chats/{first['id']}", headers=headers).json()["exchanges"][0]
    assert reopened["hidden"] and reopened["lookups"] == [] and reopened["answer"].startswith("This answer is hidden")
    ai.requests.clear()
    ai.calls = [("sales_summary", {}), ("stock_levels", {})]
    second = ask(api, headers, "And stock?", first["id"]).json()["exchanges"][1]
    assert [x["status"] for x in second["lookups"]] == ["denied", "ok"]
    # The hidden earlier turn is not sent to the AI service again.
    assert ai.requests[0]["body"]["input"] == [{"role": "user", "content": "And stock?"}]

    ai.during = lambda: grant(["dashboard.view"])
    assert ask(api, headers, "Again", first["id"]).status_code in (401, 403)
    ai.during = None
    logged = api.get(f"{BASE}/log", headers=admin).json()
    assert logged["total"] == 3 and logged["items"][0]["question"] == "Again"


def test_chats_are_private_and_deleted_chats_stay_in_the_log(world, ai, monkeypatch):
    api, admin, _ = world
    configure(monkeypatch)
    login, _ = staff(api, admin, ["talk_to_data.use"])
    headers = login()
    mine = ask(api, headers, "My private question").json()
    assert api.get(f"{BASE}/chats", headers=admin).json()["items"] == []
    for response in (api.get(f"{BASE}/chats/{mine['id']}", headers=admin),
                     api.post(f"{BASE}/chats/{mine['id']}/archive", headers=admin, json={"archived": True}),
                     api.post(f"{BASE}/chats/{mine['id']}/delete", headers=admin),
                     ask(api, admin, "Join", mine["id"])):
        assert response.status_code == 404, response.text

    archive = f"{BASE}/chats/{mine['id']}/archive"
    assert api.post(archive, headers=headers, json={"archived": True}).json()["archived"] is True
    assert api.get(f"{BASE}/chats", headers=headers).json()["items"] == []
    assert len(api.get(f"{BASE}/chats?archived=true", headers=headers).json()["items"]) == 1
    assert ask(api, headers, "More", mine["id"]).status_code == 409
    assert api.post(archive, headers=headers, json={"archived": False}).json()["archived"] is False
    assert api.post(f"{BASE}/chats/{mine['id']}/delete", headers=headers).status_code == 200
    assert api.get(f"{BASE}/chats", headers=headers).json()["items"] == []
    assert api.get(f"{BASE}/chats/{mine['id']}", headers=headers).status_code == 404

    log = api.get(f"{BASE}/log?deleted=true", headers=admin).json()
    assert log["total"] == 1
    item = log["items"][0]
    assert item["question"] == "My private question" and item["answer"] == "Here are the saved figures."
    assert item["chatDeletedAt"] and item["user"]["name"] and item["user"]["account"].startswith("EVX-")
    users = api.get(f"{BASE}/log/users", headers=admin).json()["items"]
    assert [u["name"] for u in users] == [item["user"]["name"]]
    today = talk_lookups.today().isoformat()
    assert api.get(f"{BASE}/log?date_from={today}&date_to={today}&user_id={users[0]['id']}",
                   headers=admin).json()["total"] == 1
    with Session(world[2].engine) as db:
        stored = db.execute(text("SELECT c.title_ciphertext || e.payload_ciphertext FROM talk_chats c "
                                 "JOIN talk_exchanges e ON e.chat_id=c.id")).scalar_one()
    assert "private question" not in stored and "saved figures" not in stored


def test_provider_failure_and_limit_are_formal_and_logged(world, ai, monkeypatch):
    api, admin, _ = world
    configure(monkeypatch, limit=1)
    ai.fail = "provider_error"
    exchange = ask(api, admin).json()["exchanges"][0]
    assert exchange["status"] == "failed" and exchange["answer"] is None
    assert exchange["error"] == talk_to_data.FAILED_MESSAGE
    item = api.get(f"{BASE}/log?outcome=failed", headers=admin).json()["items"][0]
    assert item["failure"] == "provider_error (HTTP 500)"
    assert ask(api, admin).status_code == 429


def test_mr_and_doctor_identities_are_refused_and_readiness_passes(world, ai, monkeypatch):
    api, admin, store = world
    configure(monkeypatch)
    from app.api.deps import current_identity
    mr = store.actor
    app.dependency_overrides[current_identity] = lambda: mr
    try:
        assert api.get(f"{BASE}/status").status_code == 403
        assert ask(api, {}).status_code == 403
        assert api.get(f"{BASE}/log").status_code == 403
    finally:
        app.dependency_overrides.clear()
    assert not ai.requests
    ready = api.get("/api/v1/health/readiness")
    assert ready.status_code == 200, ready.text


def test_periods_are_computed_by_the_system(monkeypatch):
    monkeypatch.setattr(talk_lookups, "today", lambda: date(2027, 2, 10))
    bounds = lambda **args: talk_lookups.period_bounds(args)
    assert bounds() == (date(2026, 4, 1), date(2027, 3, 31))
    assert bounds(period="last_month") == (date(2027, 1, 1), date(2027, 1, 31))
    assert bounds(period="last_quarter") == (date(2026, 10, 1), date(2026, 12, 31))
    assert bounds(period="last_financial_year") == (date(2025, 4, 1), date(2026, 3, 31))
    for bad in (dict(period="custom"), dict(period="custom", date_from="2027-01-02", date_to="2027-01-01"),
                dict(period="forever")):
        with pytest.raises(talk_lookups.LookupInvalid):
            bounds(**bad)


@pytest.mark.parametrize("provider,reply", [
    ("openai", dict(status="incomplete", output=[])),
    ("anthropic", dict(stop_reason="max_tokens", content=[dict(type="text", text="Half an ans")])),
])
def test_cut_off_and_overdue_replies_fail(monkeypatch, provider, reply):
    def run(timeout=5):
        return talk_provider.answer(provider, "m", "k", system="s", history=[], question="q", tools=[],
                                    execute=None, deadline=monotonic() + timeout)
    monkeypatch.setattr(talk_provider, "post", lambda *args: reply)
    with pytest.raises(talk_provider.ProviderError, match="provider_reply_incomplete"):
        run()
    monkeypatch.setattr(talk_provider, "post", lambda *args: sleep(3))
    with pytest.raises(talk_provider.ProviderError, match="provider_timeout"):
        run(1.5)
