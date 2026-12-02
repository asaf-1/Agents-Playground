# UI-only tests and the Python suite

[← Back to the README](../../README.md)

Two more ways the bank is tested, next to the fast browser tests that set up
their data through the API.

- **UI-only tests (TypeScript):** 37 Playwright tests that do everything a
  person does, through the page. They sign up with the form, click and type,
  and read every result off the screen. They never call the API. They cover
  every screen of the bank and both sides of every flow: the sender and the
  receiver, the asker and the payer, the customer and the staff member.
- **The Python suite:** 12 tests with [pytest](https://pytest.org) and
  Playwright for Python. A test can use the page, the API, or both in one flow.

```mermaid
flowchart LR
  ui["UI-only test<br/>form, clicks, screen"] --> page["The bank's pages"]
  py["Python test<br/>pytest"] --> page
  py --> api["The bank's API"]
  guard{"Guard:<br/>touches the API?"} -. fails the file .-> ui
```

## The UI-only tests

Each file's `describe` carries the `@ui-only` tag, so they can be run on
their own:

```bash
npm run test:ui-only          # hidden browser, all cores
npm run test:ui-only:headed   # a visible Chrome, one test at a time
```

What they cover, file by file in `tests/e2e/app/`:

| File                                     | The flows                                                                                                                            |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `react-bank-support-form.spec.ts`        | Send a ticket; its errors; staff answer from the inbox; the customer replies; Solved; a history line reported; someone else's ticket |
| `react-bank-requests-form.spec.ts`       | Its errors; Pay cancelled; the asker cancels; the payer pays; the payer declines                                                     |
| `react-bank-transfer-flow.spec.ts`       | Checking to Savings with Back; money to another customer, their bell and history                                                     |
| `react-bank-account-page.spec.ts`        | Add funds and the CSV statement; a new account; someone else's account                                                               |
| `react-bank-loans-flow.spec.ts`          | Ask with a quote; the Admin approves; the Admin rejects with a reason                                                                |
| `react-bank-shop-order-page.spec.ts`     | An order's own page; an order address that doesn't exist                                                                             |
| `react-bank-shop-staff-flow.spec.ts`     | The customer buys; the Admin packs and refunds; the customer sees each step                                                          |
| `react-bank-cards-flow.spec.ts`          | A card's limit, purchases, declines, freeze; the bank freezes it                                                                     |
| `react-bank-staff-flow.spec.ts`          | The Admin locks and unlocks a customer; the Audit log; Books                                                                         |
| `react-bank-markets-wallet-flow.spec.ts` | Buy Bitcoin; the portfolio; a swap; a send to another customer                                                                       |
| `react-bank-settings-devices.spec.ts`    | Euros and German format on other screens; a second browser signed out                                                                |
| `react-bank-developer-flow.spec.ts`      | The GraphQL explorer; an API key made, shown once, revoked                                                                           |
| `react-bank-sign-in-form.spec.ts`        | Sign up's errors; a wrong password; sent to log in and brought back                                                                  |
| `react-bank-profile-form.spec.ts`        | Cancel keeps the profile; a country the bank refuses                                                                                 |
| `react-bank-payee-form.spec.ts`          | The payee form's errors; Cancel on Delete keeps the payee                                                                            |

Two people means two browsers in one test, each signed up with the form.
Staff sign in with the bank's own Log in form. Their helpers are in
`framework/helpers/bankUi.ts`.

**The guard** (`tests/e2e/infra/ui-only-specs.spec.ts`) reads every file
tagged `@ui-only` and fails it if it reaches the API: the `request` fixture,
`page.request`, `fetch`, or a helper from `framework/helpers/bank.ts` that
takes a request. It tests itself on a made-up bad file first, so it can't
pass by finding nothing.

**A bug they found.** The Support test sends a ticket, then clicks Support in
the breadcrumb. The list still said "No tickets yet." until a reload, because
the page never refreshed it after sending. An API-set-up test couldn't see it,
because it never used the form. Fixed on 2026-12-01; the test proves it.

## The Python suite

```bash
npm run py:setup          # once: .venv/ with the pinned packages
npm run test:py           # every Python test, hidden browser
npm run test:py:headed    # the same, in a visible Chrome
npm run test:py -- -k transfer   # only tests with "transfer" in the name
```

- **Where things are:** the tests in `tests/python/` (only `test_*.py`
  files), the helpers and fixtures in `framework/python/`, the settings in
  `config/pytest.ini`.
- **Its own bank:** the suite starts its own copy of the bank on a free port,
  on an in-memory database. It never uses port 4173 or a real database.
- **Pinned packages:** `config/python-requirements.txt` pins each package to
  one version with the SHA256 of each file pip may install, on Windows and on
  Linux. pip refuses anything else (`--require-hashes`).
- **The same result block:** each test prints the same `[RESULT]` block as the
  TypeScript tests: what it expected, each API call with its status, the IDs it
  used, and the page it ended on.
- **One test, page and API together:**
  `test_money_moved_on_the_page_shows_in_the_apis_history_and_balances` moves
  money on the Transfer page, then asks the API for the balances and the
  history.

| File                | Tests | What                                                                                    |
| ------------------- | ----- | --------------------------------------------------------------------------------------- |
| `test_bank_ui.py`   | 5     | Sign up, sign out and in, a transfer, a bill, a log-in redirect                         |
| `test_bank_api.py`  | 6     | Sign-up, a wrong password, a transfer, zero refused, someone else's account, signed out |
| `test_bank_both.py` | 1     | Money moved on the page, checked through the API                                        |

## In the test runner

The [test runner](test-runner.md) shows the Python tests under **Functional**,
each right after its TypeScript twin, with a small Python icon:

- **Python API Test**, after API Test: every `tests/python/test_*_api.py`.
- **Python End-to-End (E2E) Test**, after End-to-End Test: every other
  `tests/python/test_*.py`.

A new Python file joins its suite by its name, with nothing to edit. Pressing
Run sets Python up on the GitHub machine by itself.

## On GitHub

- **Python Tests** (`python-tests.yml`) runs the suite by hand, and once a day
  inside the Daily Regression.
- It is never on a pull request. The Python tests repeat checks the
  Playwright suite already makes, so they don't slow down every PR.
- The UI-only tests are part of the normal suite, so they run on every PR
  like every other Playwright test.

## What it never does

- A UI-only test never calls the API, and its guard makes sure of it.
- The Python suite never touches a real database or the live site.
- No package is installed unless its exact file and hash are listed.
