"""The bank through its pages, in Python (md/plans/ui-only-tests-plan.md, B4).

Five journeys a person makes, done only through the page: sign up, sign out
and in, move money, pay a bill, and be sent to log in and back. Each test
signs up its own customer with the form, so tests never share data.
"""

# Regular expressions, and Playwright's page and assertions.
import re

from playwright.sync_api import Page, expect

# The bank through its pages, named steps, and the [RESULT] block.
from bank_api import PASSWORD
from bank_ui import (
    accounts_on_page,
    cents_of,
    log_out_with_menu,
    sign_up_with_form,
    usd,
)
from result_block import expected, fact
from steps import step


# A new customer has two accounts, and the total adds them up.
def test_signing_up_with_the_form_lands_on_the_bank_with_checking_and_savings(page: Page):
    expected("the profile welcome; two cards, Checking then Savings; the total is their sum")

    with step("sign up with the form"):
        sign_up_with_form(page, "Python Newcomer")

    with step("open the Bank page and read the accounts"):
        accounts = accounts_on_page(page)
        assert [a["name"] for a in accounts] == ["Checking", "Savings"], (
            "a new customer has Checking and Savings, in that order"
        )
        total = sum(cents_of(a["balance"]) for a in accounts)
        expect(page.get_by_test_id("bank-total"), "the total adds both balances").to_have_text(
            usd(total)
        )
        fact("total", usd(total))


# Log out from the menu, a wrong password is refused, the right one works.
def test_signing_out_and_in_again_with_the_form_works_and_a_wrong_password_shows_the_error(
    page: Page,
):
    expected("Log out; 'Wrong email or password.' for a wrong one; the profile for the right one")

    with step("sign up with the form, then log out from the menu"):
        email = sign_up_with_form(page, "Python Returner")
        log_out_with_menu(page)

    with step("log in with a wrong password"):
        page.goto("/app/login")
        page.get_by_test_id("login-email").fill(email)
        page.get_by_test_id("login-password").fill("not-the-password1")
        page.get_by_test_id("login-submit").click()
        expect(page.get_by_test_id("login-error"), "the form shows the refusal").to_have_text(
            "Wrong email or password."
        )

    with step("log in with the right password"):
        page.get_by_test_id("login-password").fill(PASSWORD)
        page.get_by_test_id("login-submit").click()
        expect(page.get_by_test_id("profile-email"), "signed in again").to_have_text(email)


# Money between the customer's own accounts, read back from the page.
def test_moving_money_from_checking_to_savings_changes_both_balances_by_the_amount(page: Page):
    expected("review $300.25; receipt; Checking -30025 and Savings +30025 on the Bank page")

    with step("sign up with the form and read both accounts"):
        sign_up_with_form(page, "Python Mover")
        checking, savings = accounts_on_page(page)

    with step("fill in the transfer form from Checking to Savings"):
        page.get_by_test_id(f"account-transfer-{checking['id']}").click()
        page.get_by_test_id("transfer-to-account").select_option(savings["id"])
        page.get_by_test_id("transfer-amount").fill("300.25")
        page.get_by_test_id("transfer-memo").fill("Python savings")
        page.get_by_test_id("transfer-review").click()
        expect(page.get_by_test_id("summary-amount"), "the review shows the amount").to_have_text(
            "$300.25"
        )

    with step("confirm and read the receipt"):
        page.get_by_test_id("transfer-confirm").click()
        expect(
            page.get_by_test_id("receipt-from-balance"),
            "the receipt shows Checking's new balance",
        ).to_have_text(usd(cents_of(checking["balance"]) - 30_025))

    with step("the Bank page shows both balances moved"):
        page.get_by_test_id("transfer-done").click()
        expect(
            page.get_by_test_id(f"account-balance-{checking['id']}"),
            "Checking is down by the amount",
        ).to_have_text(usd(cents_of(checking["balance"]) - 30_025))
        expect(
            page.get_by_test_id(f"account-balance-{savings['id']}"),
            "Savings is up by the amount",
        ).to_have_text(usd(cents_of(savings["balance"]) + 30_025))


# A payee saved, a bill paid with a review, and the balance lower.
def test_saving_a_payee_and_paying_a_bill_shows_the_receipt_and_lowers_the_balance(page: Page):
    expected("City Power saved; review $120.50; receipt '$120.50 to City Power'; Checking -12050")

    with step("sign up with the form and read Checking"):
        sign_up_with_form(page, "Python Bill Payer")
        checking = accounts_on_page(page)[0]

    with step("save City Power as a payee"):
        page.goto("/app/bank/bills")
        page.get_by_test_id("payee-name").fill("City Power")
        page.get_by_test_id("payee-reference").fill("ACC-100234")
        page.get_by_test_id("payee-add").click()
        expect(page.get_by_test_id("payees-list"), "the payee is listed").to_contain_text(
            "City Power"
        )

    with step("pay it $120.50, review, and confirm"):
        page.get_by_test_id("pay-payee").select_option(label="City Power · ACC-100234")
        page.get_by_test_id("pay-amount").fill("120.50")
        page.get_by_test_id("pay-memo").fill("October")
        page.get_by_test_id("pay-review").click()
        expect(page.get_by_test_id("pay-summary-amount"), "the review shows the amount").to_have_text(
            "$120.50"
        )
        page.get_by_test_id("pay-confirm").click()

    with step("read the receipt"):
        expect(page.get_by_test_id("pay-receipt-amount"), "the receipt names the payee").to_have_text(
            "$120.50 to City Power"
        )
        expect(
            page.get_by_test_id("pay-receipt-balance"),
            "the receipt shows Checking's new balance",
        ).to_have_text(usd(cents_of(checking["balance"]) - 12_050))

    with step("the Bank page shows Checking lower"):
        page.goto("/app/bank")
        expect(
            page.get_by_test_id(f"account-balance-{checking['id']}"),
            "Checking paid the bill",
        ).to_have_text(usd(cents_of(checking["balance"]) - 12_050))


# Asked to log in on the way to the bank, then taken to the bank.
def test_a_signed_out_visitor_who_opens_the_bank_is_asked_to_log_in_then_taken_back(page: Page):
    expected("signed out, /app/bank shows the log-in card; Log in has next=/bank; signing in lands on the Bank page")

    with step("sign up with the form, then log out from the menu"):
        email = sign_up_with_form(page, "Python Visitor")
        log_out_with_menu(page)

    with step("open the Bank page: it asks to log in"):
        page.goto("/app/bank")
        expect(page.get_by_test_id("signin-prompt"), "the log-in card").to_be_visible()

    with step("press Log in and sign in with the form"):
        page.get_by_test_id("signin-prompt-login").click()
        expect(page, "the Log in form remembers the Bank page").to_have_url(
            re.compile(r"/app/login\?next=%2Fbank$")
        )
        page.get_by_test_id("login-email").fill(email)
        page.get_by_test_id("login-password").fill(PASSWORD)
        page.get_by_test_id("login-submit").click()

    with step("the visitor lands back on the Bank page"):
        expect(page, "signing in goes back to the Bank page").to_have_url(re.compile(r"/app/bank$"))
        expect(page.get_by_test_id("bank-total"), "the accounts are shown").to_be_visible()
