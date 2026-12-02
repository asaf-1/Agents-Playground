"""Named steps for the Python tests (md/plans/ui-only-tests-plan.md, B3).

    with step("move $300.25 from Checking to Savings"):
        ...

The Python form of Playwright's test.step: a test reads as the things a
person does, one block each. When something inside fails, the error says
which step it was in, and the [RESULT] block prints it on a "step" line.
"""

# A context manager from a generator, and the [RESULT] block.
from contextlib import contextmanager
from typing import Iterator

import result_block


@contextmanager
def step(name: str) -> Iterator[None]:
    try:
        yield
    except Exception as error:
        # The step's name goes on the error and into the block, then the error
        # goes on to the test as before.
        error.add_note(f"in step: {name}")
        result_block.record_failed_step(name)
        raise
