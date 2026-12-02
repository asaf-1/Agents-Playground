// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// Sign-up through the form, and the id at the end of a test id.
import {
  idFromTestId,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The Bill pay page's payees used only through the page
// (md/plans/ui-only-tests-plan.md, Part A6): the Add payee form's errors, and
// Cancel in the Delete dialog. Deleting after confirming is already covered by
// react-bank-bills-loans.spec.ts.

test.describe("Payee form (UI only)", { tag: "@ui-only" }, () => {
  // Saving the form empty: the bank names both fields, and no payee is saved.
  test("the payee form names a missing name and a missing reference", async ({
    page,
  }) => {
    expected(
      "an empty Save payee: the name rule and the reference rule under their fields; still no payees",
    );

    await test.step("sign up with the form and open Bill pay", async () => {
      await signUpWithForm(page, "Payee Beginner");
      await page.goto("/app/bank/bills");
      await expect(
        page.getByTestId("payees-empty"),
        "a new customer has no payees",
      ).toHaveText("No payees yet. Save one below.");
    });

    await test.step("press Save payee with both fields empty", async () => {
      await page.getByTestId("payee-add").click();
    });

    await test.step("read the errors under the fields", async () => {
      await expect(
        page.getByTestId("payee-name-error"),
        "the name's rule is named under the name",
      ).toHaveText("Name the payee in 2 to 60 characters.");
      await expect(
        page.getByTestId("payee-reference-error"),
        "the reference's rule is named under the reference",
      ).toHaveText(
        "Use 2 to 40 letters, digits, spaces, dots, slashes or dashes.",
      );
      await expect(
        page.getByTestId("payees-empty"),
        "no payee was saved",
      ).toBeVisible();
      fact("refused", "empty name, empty reference");
    });
  });

  // Delete asks first; Cancel keeps the payee, also after a reload.
  test("Cancel in the Delete dialog keeps the payee", async ({ page }) => {
    expected(
      "Water Works saved; Delete opens 'Delete Water Works?'; Cancel closes it; the payee is still listed, also after a reload",
    );
    const name = "Water Works";
    const reference = "WW-2041";

    await test.step("sign up with the form and open Bill pay", async () => {
      await signUpWithForm(page, "Payee Keeper");
      await page.goto("/app/bank/bills");
    });

    // The new payee's row; its id is the end of the row's test id.
    let payeeId = "";
    await test.step("save a payee with the form", async () => {
      await page.getByTestId("payee-name").fill(name);
      await page.getByTestId("payee-reference").fill(reference);
      await page.getByTestId("payee-add").click();
      const row = page.locator('[data-testid^="payee-row-"]');
      await expect(row, "the payee is listed").toHaveCount(1);
      await expect(row, "with its name and reference").toContainText(
        `${name} ${reference}`,
      );
      payeeId = await idFromTestId(row, "payee-row-");
      fact("payeeId", payeeId);
    });

    await test.step("press Delete, read the question, press Cancel", async () => {
      await page.getByTestId(`payee-delete-${payeeId}`).click();
      const dialog = page.getByTestId("payee-delete-dialog");
      await expect(dialog, "Delete asks first, naming the payee").toContainText(
        `Delete ${name}?`,
      );
      await page.getByTestId("payee-delete-cancel").click();
      await expect(dialog, "Cancel closes the dialog").toBeHidden();
    });

    await test.step("the payee is still there, also after a reload", async () => {
      await expect(
        page.getByTestId(`payee-row-${payeeId}`),
        "the payee stays after Cancel",
      ).toContainText(name);
      await page.reload();
      await expect(
        page.getByTestId(`payee-row-${payeeId}`),
        "the bank kept the payee",
      ).toContainText(name);
    });
  });
});
