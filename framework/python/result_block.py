"""The [RESULT] block for the Python suite (md/plans/ui-only-tests-plan.md, B3).

Every test prints one block when it ends, passed or failed, in the same layout
as framework/fixtures/resultBlock.ts: the test, its file and line, its status,
what it expected, each API call it made with the status that came back, the
values it checked, and the page it ended on. It never prints headers, cookies
or bodies, and it hides the value of any query parameter whose name looks
secret. playground_fixtures.py starts and prints it; a test adds to it with
expected() and fact().
"""

# Regular expressions, JSON, URL parts, and typed records.
import json
import re
from dataclasses import dataclass, field
from typing import Any, Optional
from urllib.parse import parse_qsl, urlsplit


# What the running test has recorded so far.
@dataclass
class Record:
    expected: str = "-"
    calls: list = field(default_factory=list)
    facts: list = field(default_factory=list)
    page: Optional[str] = None
    failed_step: Optional[str] = None


# One test runs at a time per process, so one record is enough. It is None
# between tests, so nothing outside a test is counted against the next one.
_current: Optional[Record] = None


# A new, empty record for the test about to run.
def start() -> Record:
    global _current
    _current = Record()
    return _current


# The record is done with once its block is printed.
def finish() -> None:
    global _current
    _current = None


# The test says what it checks, in a few words. It is printed as "expected".
def expected(text: str) -> None:
    if _current:
        _current.expected = text


# The test adds a value it used or checked. A list prints one item per line.
def fact(label: str, value: Any) -> None:
    if not _current:
        return
    if isinstance(value, (list, tuple)):
        _current.facts.append(_row(label, "" if value else "-"))
        _current.facts.extend(f"  {_text(item)}" for item in value)
        return
    _current.facts.append(_row(label, _text(value)))


# One API call and the status that came back (or "no answer").
def record_call(method: str, url: str, http: str) -> None:
    if _current:
        _current.calls.append((method.upper(), path_of(url), http))


# The page a test ended on; about:blank means it never opened one.
def record_page(url: str) -> None:
    if _current:
        _current.page = path_of(url) if url and url != "about:blank" else "-"


# The step a failed test was in (framework/python/steps.py).
def record_failed_step(name: str) -> None:
    if _current and not _current.failed_step:
        _current.failed_step = name


# The methods a test uses to call the API. Wrapping them on the class once
# records every call, from page.request, context.request or a new context.
METHODS = ("get", "post", "put", "patch", "delete", "head", "fetch")


def record_calls_on(cls: type) -> None:
    if getattr(cls, "_result_block_wrapped", False):
        return
    cls._result_block_wrapped = True
    for name in METHODS:
        _wrap(cls, name)


# The method as Playwright wrote it, plus one line in the record once the
# answer is back.
def _wrap(cls: type, name: str) -> None:
    original = getattr(cls, name)

    def recorded(self, url, *args, **kwargs):
        method = kwargs.get("method", "GET") if name == "fetch" else name
        try:
            response = original(self, url, *args, **kwargs)
        except Exception:
            record_call(method, str(url), "no answer")
            raise
        record_call(method, response.url, str(response.status))
        return response

    setattr(cls, name, recorded)


# Query parameter names whose values are never printed.
SECRET_PARAM = re.compile(r"token|secret|password|passwd|key|auth|session|cookie|code", re.I)


# The path and query of a URL, without the host; secret-looking values become
# ***, and long values are cut short so one call stays on one line.
def path_of(url: str) -> str:
    parts = urlsplit(url)
    query = "&".join(
        f"{key}={'***' if SECRET_PARAM.search(key) else _shorten(value, 30)}"
        for key, value in parse_qsl(parts.query, keep_blank_values=True)
    )
    return _shorten((parts.path or "/") + (f"?{query}" if query else ""), 120)


# The whole block as one string, printed in one piece.
def format_block(
    title: str,
    spec: str,
    status: str,
    rec: Record,
    error: str = "",
) -> str:
    lines = [_row("test", title), _row("spec", spec), _row("status", status)]
    lines.append(_row("expected", rec.expected))
    # A failed test gets the first line of its error, and the step it was in.
    if error:
        lines.append(_row("error", error))
    if rec.failed_step:
        lines.append(_row("step", rec.failed_step))
    lines.extend(_call_lines(rec.calls, rec.page))
    # The values the test added, then the page it ended on.
    lines.extend(rec.facts)
    if rec.page is not None:
        lines.append(_row("page", rec.page))
    # A 42-character line on top with [RESULT] in the middle, a plain one at
    # the bottom, and blank lines around it.
    top = f"{'=' * 16} [RESULT] {'=' * 16}"
    return "\n".join(["", top, *(f"  {line}" for line in lines), "=" * 42, ""])


# The first line of an error, without terminal colours.
def first_error_line(message: str) -> str:
    plain = re.sub(r"\x1b\[[0-9;]*m", "", message or "")
    first = next((line.strip() for line in plain.splitlines() if line.strip()), "")
    return _shorten(first, 160)


# The calls: one reads as "request" and "http", several as a numbered list; a
# test with no calls and no page shows "request: -".
def _call_lines(calls: list, page: Optional[str]) -> list:
    if not calls:
        return [_row("request", "-")] if page is None else []
    if len(calls) == 1:
        method, path, http = calls[0]
        return [_row("request", f"{method} {path}"), _row("http", http)]
    shown = [
        f"  {index:>2}. {method} {path} -> {http}"
        for index, (method, path, http) in enumerate(calls[:50], start=1)
    ]
    more = [f"  + {len(calls) - 50} more"] if len(calls) > 50 else []
    return [_row("calls", len(calls)), *shown, *more]


# A value as one short line: "-" for nothing, JSON for a dict or list.
def _text(value: Any) -> str:
    if value is None or value == "":
        return "-"
    if isinstance(value, str):
        return _shorten(" ".join(value.split()), 160)
    if isinstance(value, (dict, list)):
        return _shorten(json.dumps(value), 160)
    return str(value)


# "label     : value", with the labels lined up.
def _row(label: str, value: Any) -> str:
    return f"{label:<10}: {value}".rstrip()


# Cuts a long value and adds "...".
def _shorten(value: str, limit: int) -> str:
    return f"{value[:limit]}..." if len(value) > limit else value
