"""The bank through its API, in Python (md/plans/ui-only-tests-plan.md, B4).

Six API rules: sign-up, a wrong password, a transfer recorded on both sides,
a zero transfer refused, someone else's account hidden, and nothing without a
session. Every status is checked with expect_status, which says what the server
answered when it is wrong. Planted faults stay off: they arm only for a runKey,
and these tests send none.
"""

# Playwright's request context, and the fixture that makes more of them.
from typing import Callable

from playwright.sync_api import APIRequestContext, BrowserContext

# The bank through its API, named steps, and the [RESULT] block.
from bank_api import accounts, expect_status, history, sign_in, sign_up
from result_block import expected, fact
from steps import step


# Sign-up opens Checking and Savings, and the total adds them up.
def test_signing_up_answers_201_with_checking_and_savings(api: APIRequestContext):
    expected("register 201; two accounts, checking then savings; totalCents is their sum")

    with step("sign up"):
        sign_up(api, "Python API Newcomer")

    with step("list the accounts"):
        listed = accounts(api)
        kinds = [account["kind"] for account in listed["accounts"]]
        assert kinds == ["checking", "savings"], f"a new customer has checking and savings, got {kinds}"
        total = sum(account["balanceCents"] for account in listed["accounts"])
        assert listed["totalCents"] == total, "totalCents adds both balances"
        fact("total", total)


# A wrong password is refused with its code.
def test_a_wrong_password_answers_401_invalid_credentials(api: APIRequestContext):
    expected("login with a wrong password: 401 INVALID_CREDENTIALS")

    with step("sign up"):
        email, _ = sign_up(api, "Python API Forgetter")

    with step("log in with a wrong password"):
        response = sign_in(api, email, "not-the-password1")
        expect_status(response, 401, "a wrong password is refused")
        assert response.json()["code"] == "INVALID_CREDENTIALS", "the refusal names its reason"


# A transfer moves the amount once and writes one line on each side.
def test_a_transfer_from_checking_to_savings_moves_the_amount_once_with_both_history_lines(
    api: APIRequestContext,
):
    expected(
        "201 not replayed; Checking -12345, Savings +12345; one transfer_out and one transfer_in with the same transferId"
    )

    with step("sign up and read the accounts"):
        sign_up(api, "Python API Mover")
        checking, savings = accounts(api)["accounts"]

    with step("move $123.45 from Checking to Savings"):
        response = api.post(
            "/api/bank/transfers",
            data={
                "fromAccountId": checking["id"],
                "toAccountNumber": savings["number"],
                "amountCents": 12_345,
                "memo": "Python monthly savings",
            },
        )
        expect_status(response, 201, "the transfer is made")
        body = response.json()
        transfer_id = body["transfer"]["id"]
        fact("transferId", transfer_id)
        assert body["replayed"] is False, "a first transfer is not a replay"

    with step("both balances moved by the amount"):
        after = {account["id"]: account["balanceCents"] for account in accounts(api)["accounts"]}
        assert after[checking["id"]] == checking["balanceCents"] - 12_345, "Checking is down by the amount"
        assert after[savings["id"]] == savings["balanceCents"] + 12_345, "Savings is up by the amount"

    with step("each history has its side, once"):
        out = [row for row in history(api, checking["id"]) if row.get("transferId") == transfer_id]
        inbound = [row for row in history(api, savings["id"]) if row.get("transferId") == transfer_id]
        assert len(out) == 1 and out[0]["kind"] == "transfer_out", "Checking has one transfer_out line"
        assert out[0]["amountCents"] == -12_345, "the out line is minus the amount"
        assert len(inbound) == 1 and inbound[0]["kind"] == "transfer_in", "Savings has one transfer_in line"
        assert inbound[0]["amountCents"] == 12_345, "the in line is the amount"


# Zero is not an amount: refused, and nothing moves.
def test_a_transfer_of_zero_answers_400_validation_failed_and_no_money_moves(
    api: APIRequestContext,
):
    expected("amountCents 0: 400 VALIDATION_FAILED naming amountCents; both balances as before")

    with step("sign up and read the accounts"):
        sign_up(api, "Python API Zero")
        before = accounts(api)
        checking, savings = before["accounts"]

    with step("try to move zero"):
        response = api.post(
            "/api/bank/transfers",
            data={
                "fromAccountId": checking["id"],
                "toAccountNumber": savings["number"],
                "amountCents": 0,
            },
        )
        expect_status(response, 400, "a zero transfer is refused")
        body = response.json()
        assert body["code"] == "VALIDATION_FAILED", "the refusal is a validation one"
        assert "amountCents" in body["errors"], "it names the amount field"

    with step("no money moved"):
        assert accounts(api)["accounts"] == before["accounts"], "both balances are unchanged"


# Someone else's account doesn't exist, as far as this customer can tell.
def test_another_customers_account_answers_404_account_not_found(
    api: APIRequestContext, new_context: Callable[[], BrowserContext]
):
    expected("the other customer's Checking id from this customer: 404 ACCOUNT_NOT_FOUND")

    with step("another customer signs up in their own context"):
        other = new_context().request
        sign_up(other, "Python API Owner")
        theirs = accounts(other)["accounts"][0]
        fact("their account", theirs["id"])

    with step("this customer signs up and asks for that account"):
        sign_up(api, "Python API Snoop")
        response = api.get(f"/api/bank/accounts/{theirs['id']}")
        expect_status(response, 404, "someone else's account is not found")
        assert response.json()["code"] == "ACCOUNT_NOT_FOUND", "the answer says no such account"


# After logging out, the accounts are closed to this context.
def test_signed_out_the_accounts_answer_401_not_signed_in(api: APIRequestContext):
    expected("signed up, accounts 200; after logout, accounts 401 NOT_SIGNED_IN")

    with step("sign up: the accounts open"):
        sign_up(api, "Python API Leaver")
        accounts(api)

    with step("log out"):
        # The bank takes only JSON bodies, so an empty one is sent.
        expect_status(api.post("/api/bank/logout", data={}), 200, "logging out is accepted")

    with step("ask for the accounts again"):
        response = api.get("/api/bank/accounts")
        expect_status(response, 401, "signed out, the accounts are refused")
        assert response.json()["code"] == "NOT_SIGNED_IN", "the answer says to sign in first"
