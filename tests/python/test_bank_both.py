"""The page and the API in one flow, in Python (md/plans/ui-only-tests-plan.md, B4).

Money moved on the page must be what the API says happened: the same balances,
and one line on each side with the same transfer id. page.request shares the
page's cookies, so the API calls are the same customer's.
"""

# Playwright's page and assertions.
from playwright.sync_api import Page, expect

# The bank through its pages and its API, named steps, and the [RESULT] block.
from bank_api import accounts, history
from bank_ui import accounts_on_page, cents_of, sign_up_with_form, usd
from result_block import expected, fact
from steps import step


def test_money_moved_on_the_page_shows_in_the_apis_history_and_balances(page: Page):
    expected(
        "$42.10 moved on the page; the API's balances equal the page's; one transfer_out and one transfer_in with the memo and the same transferId"
    )

    with step("sign up with the form and read both accounts on the page"):
        sign_up_with_form(page, "Python Both Ways")
        checking, savings = accounts_on_page(page)

    with step("move $42.10 from Checking to Savings on the page"):
        page.goto("/app/bank/transfer")
        page.get_by_test_id("transfer-to-account").select_option(savings["id"])
        page.get_by_test_id("transfer-amount").fill("42.10")
        page.get_by_test_id("transfer-memo").fill("Both ways")
        page.get_by_test_id("transfer-review").click()
        page.get_by_test_id("transfer-confirm").click()
        expect(page.get_by_test_id("receipt-amount"), "the receipt shows the amount").to_have_text(
            "$42.10"
        )

    with step("the API's balances match the page"):
        listed = {account["id"]: account for account in accounts(page.request)["accounts"]}
        assert listed[checking["id"]]["balanceCents"] == cents_of(checking["balance"]) - 4_210, (
            "the API has Checking down by the amount"
        )
        assert listed[savings["id"]]["balanceCents"] == cents_of(savings["balance"]) + 4_210, (
            "the API has Savings up by the amount"
        )
        page.goto("/app/bank")
        expect(
            page.get_by_test_id(f"account-balance-{checking['id']}"),
            "the page shows the API's Checking balance",
        ).to_have_text(usd(listed[checking["id"]]["balanceCents"]))

    with step("the API's history has one line on each side"):
        out = [row for row in history(page.request, checking["id"]) if row.get("memo") == "Both ways"]
        inbound = [row for row in history(page.request, savings["id"]) if row.get("memo") == "Both ways"]
        assert len(out) == 1 and out[0]["kind"] == "transfer_out", "Checking has one transfer_out line"
        assert len(inbound) == 1 and inbound[0]["kind"] == "transfer_in", "Savings has one transfer_in line"
        assert out[0]["transferId"] == inbound[0]["transferId"], "both lines are the same transfer"
        fact("transferId", out[0]["transferId"])
