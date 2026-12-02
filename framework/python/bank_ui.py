"""The bank through its pages, for the Python tests (md/plans/ui-only-tests-plan.md, B3).

The Python twin of framework/helpers/bankUi.ts: each helper does what a person
does, through the page (fill a form, click, read the screen), and none of them
calls the API.
"""

# Regular expressions, and Playwright's page and assertions.
import re

from playwright.sync_api import Page, expect

# Unique emails and the shared password, and the [RESULT] block.
from bank_api import PASSWORD, unique_email
from result_block import fact


# Signs up a new customer with the Sign up form. The page lands on the profile
# with its welcome, signed in as them. Returns the email.
def sign_up_with_form(page: Page, full_name: str) -> str:
    email = unique_email("py-ui")
    page.goto("/app/signup")
    page.get_by_test_id("signup-fullName").fill(full_name)
    page.get_by_test_id("signup-email").fill(email)
    page.get_by_test_id("signup-password").fill(PASSWORD)
    page.get_by_test_id("signup-confirmPassword").fill(PASSWORD)
    page.get_by_test_id("signup-acceptTerms").check()
    page.get_by_test_id("signup-submit").click()
    expect(
        page.get_by_test_id("profile-welcome"),
        f"the new customer {full_name} is welcomed on the profile",
    ).to_be_visible()
    fact("customer", email)
    return email


# Signs in with the Log in form; the page lands on the profile with the email.
def sign_in_with_form(page: Page, email: str, password: str = PASSWORD) -> None:
    page.goto("/app/login")
    page.get_by_test_id("login-email").fill(email)
    page.get_by_test_id("login-password").fill(password)
    page.get_by_test_id("login-submit").click()
    expect(
        page.get_by_test_id("profile-email"),
        f"the profile shows {email} signed in",
    ).to_have_text(email)
    fact("signed in", email)


# Logs out from the account menu, and checks the menu offers Log in again.
def log_out_with_menu(page: Page) -> None:
    page.get_by_test_id("account-menu-trigger").click()
    page.get_by_test_id("account-menu-logout").click()
    page.get_by_test_id("account-menu-trigger").click()
    expect(
        page.get_by_test_id("account-menu-login"),
        "the menu offers Log in again: signed out",
    ).to_be_visible()
    page.keyboard.press("Escape")


# The signed-in customer's accounts, read from the Bank page's cards in the
# order shown (Checking, then Savings, for a new customer).
def accounts_on_page(page: Page) -> list:
    page.goto("/app/bank")
    cards = page.locator('[data-testid^="bank-account-card-"]')
    expect(cards.first, "the Bank page shows the accounts").to_be_visible()
    accounts = []
    for card in cards.all():
        account_id = card.get_attribute("data-testid").removeprefix("bank-account-card-")
        accounts.append(
            {
                "id": account_id,
                "name": page.get_by_test_id(f"account-name-{account_id}").inner_text(),
                "number": page.get_by_test_id(f"account-number-{account_id}").inner_text(),
                "balance": page.get_by_test_id(f"account-balance-{account_id}").inner_text(),
            }
        )
    fact("accounts", [f"{a['name']} {a['number']} {a['balance']}" for a in accounts])
    return accounts


# Money as the pages print it ("$1,250.50", "-$300.25") back in cents.
def cents_of(text: str) -> int:
    digits = re.sub(r"[^0-9.]", "", text)
    if not digits:
        raise ValueError(f'"{text}" is not an amount of money')
    cents = round(float(digits) * 100)
    return -cents if text.strip().startswith("-") else cents


# Cents the way the pages print them in dollars: 125050 -> "$1,250.50".
def usd(cents: int) -> str:
    sign = "-" if cents < 0 else ""
    return f"{sign}${abs(cents) / 100:,.2f}"
