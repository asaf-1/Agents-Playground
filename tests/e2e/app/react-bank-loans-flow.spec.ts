// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The type of a browser page.
import type { Page } from "@playwright/test";
// The demo Admin's email, and money the way the pages print it (plain values;
// neither calls anything).
import { DEMO, usd } from "../../../framework/helpers/bank";
// Sign-up and staff sign-in through the forms, the accounts as the Bank page
// shows them, money read back off the page, and the id at the end of a test id.
import {
  accountsOnPage,
  centsOf,
  idFromTestId,
  signInStaffWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// Loans, used only through the page (md/plans/ui-only-tests-plan.md, Part A+,
// A13), in both directions: the customer asks on Loans with a live quote, the
// demo Admin decides on Loan requests, and the customer sees the decision,
// the bell and, when approved, the money. Screens: Loans, Loan requests, the
// bell, Bank.

// The customer asks for a loan into their first account on the Loans page and
// sees it Pending. Returns the loan's id from its row.
async function askForLoan(
  page: Page,
  amount: string,
  purpose: string,
): Promise<string> {
  await page.goto("/app/bank/loans");
  await page.getByTestId("loan-amount").fill(amount);
  await page.getByTestId("loan-term").selectOption("24");
  await expect(
    page.getByTestId("quote-monthly"),
    "the live quote shows a monthly payment",
  ).toHaveText(/^\$[\d,]+\.\d{2}$/);
  await page.getByTestId("loan-purpose").fill(purpose);
  await page.getByTestId("loan-submit").click();
  await expect(
    page.getByTestId("loan-sent"),
    "the page says the request was sent",
  ).toBeVisible();
  const row = page.locator('[data-testid^="loan-row-"]');
  await expect(row, "the loan is listed once").toHaveCount(1);
  const id = await idFromTestId(row, "loan-row-");
  await expect(
    page.getByTestId(`loan-status-${id}`),
    "a new loan waits as Pending",
  ).toContainText("Pending");
  fact("loanId", id);
  return id;
}

// The demo Admin, in their own browser, opens Loan requests and picks
// Approve or Reject on one loan from its ⋯ menu.
async function openDecision(
  admin: Page,
  loanId: string,
  action: "approve" | "reject",
): Promise<void> {
  await signInStaffWithForm(admin, DEMO.admin);
  await admin.goto("/app/admin/loans");
  await expect(
    admin.getByTestId(`loan-request-row-${loanId}`),
    "the loan waits on Loan requests",
  ).toBeVisible();
  await admin.getByTestId(`loan-actions-${loanId}`).click();
  await admin.getByTestId(`loan-${action}-${loanId}`).click();
}

test.describe("Loans (UI only)", { tag: "@ui-only" }, () => {
  // Approved: the customer gets the money and is told.
  test("the customer asks with a quote, the Admin approves on Loan requests, and the money arrives", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "Pending on Loans; the Admin's dialog 'Approve $10,000.00 for Car Buyer?'; the row leaves Waiting, Approved under All; the customer's loan Approved, the bell 'Your loan was approved', Checking +1000000",
    );

    const [checking] =
      await test.step("the customer signs up and reads Checking", async () => {
        await signUpWithForm(page, "Car Buyer");
        return accountsOnPage(page);
      });

    let loanId = "";
    await test.step("the customer asks for $10,000 over 24 months", async () => {
      loanId = await askForLoan(page, "10,000", "Car");
    });

    const adminContext = await browser.newContext({ baseURL });
    const admin = await adminContext.newPage();

    await test.step("the Admin approves it with a note", async () => {
      await openDecision(admin, loanId, "approve");
      await expect(
        admin.getByTestId("loan-decision-dialog"),
        "the dialog names the amount and the customer",
      ).toContainText("Approve $10,000.00 for Car Buyer?");
      await admin.getByTestId("loan-note").fill("Steady income.");
      await admin.getByTestId("loan-decision-confirm").click();
      await expect(
        admin.getByTestId("loan-decision-dialog"),
        "the dialog closes",
      ).toHaveCount(0);
      await expect(
        admin.getByTestId(`loan-request-row-${loanId}`),
        "it leaves the Waiting list",
      ).toHaveCount(0);
      await admin.getByTestId("loan-filter-all").click();
      await expect(
        admin.getByTestId(`loan-request-status-${loanId}`),
        "All shows it Approved",
      ).toContainText("Approved");
    });

    await test.step("the customer sees Approved, the bell, and the money", async () => {
      await page.goto("/app/bank/loans");
      await expect(
        page.getByTestId(`loan-status-${loanId}`),
        "the customer's loan reads Approved",
      ).toContainText("Approved");
      await page.getByTestId("notif-bell").click();
      await expect(
        page.locator('[data-testid^="notif-item-"]').first(),
        "the bell says it was approved",
      ).toContainText("Your loan was approved");
      await page.keyboard.press("Escape");
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "the $10,000 reached Checking",
      ).toHaveText(usd(centsOf(checking.balance) + 1_000_000));
    });

    await adminContext.close();
  });

  // Rejected: a reason is required, and the customer reads it; no money.
  test("the Admin rejects with a reason, and the customer reads it with no money paid", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "no reason: 'Say why the loan is rejected.'; with one the dialog closes; the customer's loan Rejected with 'Income too low.', the bell 'Your loan was rejected', Checking as before",
    );

    const [checking] =
      await test.step("the customer signs up and reads Checking", async () => {
        await signUpWithForm(page, "Hopeful Borrower");
        return accountsOnPage(page);
      });

    let loanId = "";
    await test.step("the customer asks for $5,000 over 24 months", async () => {
      loanId = await askForLoan(page, "5,000", "Boat");
    });

    const adminContext = await browser.newContext({ baseURL });
    const admin = await adminContext.newPage();

    await test.step("the Admin tries to reject with no reason, then gives one", async () => {
      await openDecision(admin, loanId, "reject");
      await admin.getByTestId("loan-decision-confirm").click();
      await expect(
        admin.getByTestId("loan-decision-error"),
        "a rejection needs a reason",
      ).toHaveText("Say why the loan is rejected.");
      await admin.getByTestId("loan-note").fill("Income too low.");
      await admin.getByTestId("loan-decision-confirm").click();
      await expect(
        admin.getByTestId("loan-decision-dialog"),
        "the dialog closes",
      ).toHaveCount(0);
    });

    await test.step("the customer reads Rejected and the reason; no money", async () => {
      await page.goto("/app/bank/loans");
      const status = page.getByTestId(`loan-status-${loanId}`);
      await expect(status, "the loan reads Rejected").toContainText("Rejected");
      await expect(status, "with the Admin's reason").toContainText(
        "Income too low.",
      );
      await page.getByTestId("notif-bell").click();
      await expect(
        page.locator('[data-testid^="notif-item-"]').first(),
        "the bell says it was rejected",
      ).toContainText("Your loan was rejected");
      await page.keyboard.press("Escape");
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "no money was paid",
      ).toHaveText(checking.balance);
    });

    await adminContext.close();
  });
});
