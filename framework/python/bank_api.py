"""The bank through its API, for the Python tests (md/plans/ui-only-tests-plan.md, B3).

The Python twin of framework/helpers/bank.ts and apiCheck.ts. Every call goes
through a Playwright request context: page.request shares the page's cookies,
so a test can sign up here and then use the page as that customer, or the
other way round. The bank's session is the pb_session cookie (bank/auth.js).
"""

# Time, the process id, random text, JSON, and Playwright's request types.
import json
import os
import secrets
import time
from typing import Any

from playwright.sync_api import APIRequestContext, APIResponse

# The [RESULT] block.
from result_block import fact

# The password every test customer gets.
PASSWORD = "practice123"

# Counts the emails made by this process, so two in the same millisecond differ.
_counter = 0


# A new email nobody has used: the prefix, the time, the process, a count and
# a random tail.
def unique_email(prefix: str) -> str:
    global _counter
    _counter += 1
    stamp = int(time.time() * 1000)
    return f"{prefix}-{stamp}-{os.getpid()}-{_counter}-{secrets.token_hex(3)}@example.test"


# What the server said, in one line: its code, its sentence and the fields it
# named, or the start of the body.
def server_said(response: APIResponse) -> str:
    try:
        text = response.text()
    except Exception:
        return "no body"
    if not text.strip():
        return "an empty body"
    try:
        body = json.loads(text)
    except ValueError:
        return text.strip()[:300]
    sentence = body.get("message") or body.get("detail") or body.get("title")
    parts = [part for part in (body.get("code"), sentence) if isinstance(part, str)]
    errors = body.get("errors")
    if isinstance(errors, dict):
        parts.extend(f"{field}: {problem}" for field, problem in errors.items())
    return " · ".join(parts)[:300] if parts else text.strip()[:300]


# The status check every API test uses: `rule` says what should be true, and a
# wrong status adds what the server answered, so a failure reads
#   AssertionError: the transfer is made: the server answered 400: VALIDATION_FAILED ...
def expect_status(response: APIResponse, status: int, rule: str) -> None:
    actual = response.status
    if actual != status:
        answer = server_said(response)
        fact("server answered", f"{actual}: {answer}")
        raise AssertionError(f"{rule}: the server answered {actual}: {answer}")


# Signs up a fresh customer (201) and returns the email and the answer.
def sign_up(request: APIRequestContext, full_name: str) -> tuple:
    email = unique_email("py-api")
    response = request.post(
        "/api/bank/register",
        data={"fullName": full_name, "email": email, "password": PASSWORD, "acceptTerms": True},
    )
    expect_status(response, 201, f"signing up {full_name} is accepted")
    body = response.json()
    fact("customer", email)
    fact("userId", body["user"]["id"])
    return email, body


# Signs in and returns the answer, checked or not as the test says.
def sign_in(request: APIRequestContext, email: str, password: str = PASSWORD) -> APIResponse:
    return request.post("/api/bank/login", data={"email": email, "password": password})


# The signed-in customer's accounts and their total (checked 200).
def accounts(request: APIRequestContext) -> dict[str, Any]:
    response = request.get("/api/bank/accounts")
    expect_status(response, 200, "the customer's accounts are listed")
    return response.json()


# One account's history, the newest first (checked 200).
def history(request: APIRequestContext, account_id: str) -> list:
    response = request.get(f"/api/bank/accounts/{account_id}/transactions?pageSize=100")
    expect_status(response, 200, "the account's history is listed")
    return response.json()["transactions"]
