"""The Python suite's fixtures, loaded as a pytest plugin (md/plans/ui-only-tests-plan.md, B3).

config/pytest.ini loads it with `-p playground_fixtures`, so tests/python holds
only test files (no conftest.py). It gives each run one bank and one browser,
and each test a fresh browser context:

- `page`: a new page; page.request is its API client, with the same cookies.
- `api`: a request context of its own, for tests that only call the API.
- `new_context`: makes more contexts (a second customer, staff), each closed
  when the test ends.

Every test prints its [RESULT] block when it ends (framework/python/result_block.py).
"""

# The environment, the platform, pytest, Playwright, the bank, and the
# [RESULT] block.
import os
import sys
from typing import Callable, Iterator

import pytest
from playwright.sync_api import (
    APIRequestContext,
    Browser,
    BrowserContext,
    Page,
    expect,
    sync_playwright,
)

import result_block
from bank_server import BankServer

# Every check waits up to 10 seconds, enough for a slow GitHub runner.
expect.set_options(timeout=10_000)

# Every API call, from any request context, goes into the running test's block.
result_block.record_calls_on(APIRequestContext)


# One bank for the whole run, stopped at the end.
@pytest.fixture(scope="session")
def bank() -> Iterator[BankServer]:
    server = BankServer()
    yield server
    server.stop()


# pytest's own --headed option: a visible Chrome (VS Code's ▶ buttons pass it).
def pytest_addoption(parser: pytest.Parser) -> None:
    parser.addoption(
        "--headed",
        action="store_true",
        default=False,
        help="show the browser while the tests run",
    )


# One browser for the whole run: the installed Chrome on Windows (nothing to
# download, as in playwright.config.ts), Playwright's own Chromium elsewhere.
# Hidden, unless pytest got --headed or `npm run test:py:headed` set
# PLAYGROUND_HEADED=1.
@pytest.fixture(scope="session")
def browser(pytestconfig: pytest.Config) -> Iterator[Browser]:
    with sync_playwright() as playwright:
        channel = "chrome" if sys.platform == "win32" else None
        headed = (
            pytestconfig.getoption("headed")
            or os.environ.get("PLAYGROUND_HEADED") == "1"
        )
        launched = playwright.chromium.launch(channel=channel, headless=not headed)
        yield launched
        launched.close()


# Makes browser contexts on the bank's address; every one is closed at the end.
@pytest.fixture
def new_context(browser: Browser, bank: BankServer) -> Iterator[Callable[[], BrowserContext]]:
    made: list = []

    def make() -> BrowserContext:
        context = browser.new_context(
            base_url=bank.base_url,
            viewport={"width": 1440, "height": 900},
        )
        made.append(context)
        return context

    yield make
    for context in made:
        context.close()


# A fresh page; the block remembers the address it ended on.
@pytest.fixture
def page(new_context: Callable[[], BrowserContext]) -> Iterator[Page]:
    opened = new_context().new_page()
    yield opened
    result_block.record_page(opened.url)


# A request context with no page, for API-only tests.
@pytest.fixture
def api(new_context: Callable[[], BrowserContext]) -> APIRequestContext:
    return new_context().request


# Keeps each phase's report on the test, so the block can say how it ended.
@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo):
    outcome = yield
    report = outcome.get_result()
    setattr(item, f"rep_{report.when}", report)


# Around every test: an empty record, the test, then the block, printed
# straight to the terminal so it shows for passed tests too.
@pytest.fixture(autouse=True)
def _result_block(request: pytest.FixtureRequest, capsys: pytest.CaptureFixture) -> Iterator[None]:
    record = result_block.start()
    yield
    item = request.node
    report = getattr(item, "rep_call", None) or getattr(item, "rep_setup", None)
    status, error = _status_of(report)
    # tests/python/test_x.py:12, from the repository root (pytest's --rootdir).
    path, line, _ = item.location
    spec = f"{path.replace(chr(92), '/')}:{line + 1}"
    title = item.originalname.removeprefix("test_").replace("_", " ")
    with capsys.disabled():
        print(result_block.format_block(title, spec, status, record, error))
    result_block.finish()


# PASSED, FAILED or SKIPPED (with its reason), and the first line of an error.
def _status_of(report) -> tuple:
    if report is None:
        return "UNKNOWN", ""
    if report.skipped:
        reason = report.longrepr[2] if isinstance(report.longrepr, tuple) else ""
        return (f"SKIPPED ({reason})" if reason else "SKIPPED"), ""
    if report.failed:
        message = getattr(report.longrepr, "reprcrash", None)
        text = message.message if message else str(report.longrepr)
        return "FAILED", result_block.first_error_line(text)
    return "PASSED", ""
