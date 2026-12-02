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
// shows them, a customer found on Bank users, money read back off the page,
// and the id at the end of a test id.
import {
  accountsOnPage,
  centsOf,
  findOnBankUsers,
  idFromTestId,
  signInStaffWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// Cards, used only through the page (md/plans/ui-only-tests-plan.md, Part A+,
// A15), in both directions: the customer gets and runs their own card, and
// the bank freezes it from Bank users while the customer watches. Screens:
// Cards, the account page, Bank users and its customer dialog.

// The customer gets a card on Checking from the Cards page. Returns the
// card's id, read from its test id.
async function getCard(page: Page, checkingId: string): Promise<string> {
  await page.goto("/app/bank/cards");
  await expect(
    page.getByTestId("cards-empty"),
    "a new customer has no card",
  ).toBeVisible();
  await page.getByTestId(`card-get-${checkingId}`).click();
  const card = page.locator('[data-testid^="card-"][data-status]').first();
  await expect(card, "the new card is shown").toBeVisible();
  const id = await idFromTestId(card, "card-");
  await expect(
    page.getByTestId(`card-status-${id}`),
    "a new card is Active",
  ).toHaveText("Active");
  fact("cardId", id);
  return id;
}

test.describe("Cards (UI only)", { tag: "@ui-only" }, () => {
  // The customer's own card, from first use to freeze and back.
  test("get a card, set a limit, pay, be declined over the limit and frozen, unfreeze, and see it in the history", async ({
    page,
  }) => {
    expected(
      "an Active masked card; limit $200.00; $45.00 approved at Cloud Coffee; $300 declined over the limit; frozen declines; Active again; Checking -4500 with a 'Card purchase' line",
    );

    const [checking] =
      await test.step("sign up with the form and read Checking", async () => {
        await signUpWithForm(page, "Coffee Lover");
        return accountsOnPage(page);
      });

    let id = "";
    await test.step("get a card on Checking: masked and Active", async () => {
      id = await getCard(page, checking.id);
      await expect(
        page.getByTestId(`card-masked-${id}`),
        "the number is masked to its last four digits",
      ).toHaveText(/^•••• •••• •••• \d{4}$/);
    });

    await test.step("set a daily limit of $200", async () => {
      await page.getByTestId(`card-limit-input-${id}`).fill("200");
      await page.getByTestId(`card-limit-save-${id}`).click();
      await expect(
        page.getByTestId(`card-limit-${id}`),
        "the card shows the new limit",
      ).toContainText("Daily limit $200.00");
    });

    await test.step("pay $45 at Cloud Coffee", async () => {
      await page
        .getByTestId(`spend-merchant-${id}`)
        .selectOption("Cloud Coffee");
      await page.getByTestId(`spend-amount-${id}`).fill("45");
      await page.getByTestId(`spend-submit-${id}`).click();
      await expect(
        page.getByTestId(`spend-result-${id}`),
        "the purchase is approved",
      ).toHaveText("Approved: $45.00 at Cloud Coffee.");
      await expect(
        page.getByTestId(`charges-${id}`),
        "the card lists the charge",
      ).toContainText("Cloud Coffee");
    });

    await test.step("try $300: declined over the limit", async () => {
      await page.getByTestId(`spend-amount-${id}`).fill("300");
      await page.getByTestId(`spend-submit-${id}`).click();
      await expect(
        page.getByTestId(`spend-result-${id}`),
        "the bank says why",
      ).toContainText(
        "Declined: This would take today's spending past the card's daily limit.",
      );
    });

    await test.step("freeze it: a purchase is declined; unfreeze it", async () => {
      await page.getByTestId(`card-freeze-${id}`).click();
      await expect(
        page.getByTestId(`card-status-${id}`),
        "the card is Frozen",
      ).toHaveText("Frozen");
      await page.getByTestId(`spend-amount-${id}`).fill("5");
      await page.getByTestId(`spend-submit-${id}`).click();
      await expect(
        page.getByTestId(`spend-result-${id}`),
        "a frozen card declines",
      ).toContainText("Declined: The card is frozen.");
      await page.getByTestId(`card-freeze-${id}`).click();
      await expect(
        page.getByTestId(`card-status-${id}`),
        "the card is Active again",
      ).toHaveText("Active");
    });

    await test.step("Checking is down by the one purchase, listed in its history", async () => {
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "only the approved $45 left Checking",
      ).toHaveText(usd(centsOf(checking.balance) - 4_500));
      await page.getByTestId(`account-view-${checking.id}`).click();
      await expect(
        page.getByTestId("history-table"),
        "the history lists the card purchase",
      ).toContainText("Card purchase");
    });
  });

  // The bank freezes the card from Bank users; the customer can't undo it.
  test("the Admin freezes a card from Bank users, the customer can't undo it, and the Admin lets it go", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the Admin's dialog shows the card Active, then 'Frozen by the bank'; the customer sees 'Frozen by the bank', a disabled button and the note; after the Admin unfreezes, the customer sees Active",
    );

    let email = "";
    let cardId = "";
    await test.step("the customer signs up and gets a card", async () => {
      email = await signUpWithForm(page, "Watched Cardholder");
      const [checking] = await accountsOnPage(page);
      cardId = await getCard(page, checking.id);
    });

    const adminContext = await browser.newContext({ baseURL });
    const admin = await adminContext.newPage();
    const dialog = admin.getByTestId("bank-user-dialog");

    await test.step("the Admin opens the customer on Bank users and freezes the card", async () => {
      await signInStaffWithForm(admin, DEMO.admin);
      const userId = await findOnBankUsers(admin, email);
      await admin.getByTestId(`admin-actions-${userId}`).click();
      await admin.getByTestId(`admin-view-${userId}`).click();
      await expect(
        dialog.getByTestId(`bank-user-card-status-${cardId}`),
        "the Admin sees the card Active",
      ).toHaveText("Active");
      await dialog.getByTestId(`bank-user-card-freeze-${cardId}`).click();
      await expect(
        dialog.getByTestId(`bank-user-card-status-${cardId}`),
        "the Admin froze it",
      ).toHaveText("Frozen by the bank");
    });

    await test.step("the customer sees it frozen by the bank and can't undo it", async () => {
      await page.reload();
      await expect(
        page.getByTestId(`card-status-${cardId}`),
        "the customer sees who froze it",
      ).toHaveText("Frozen by the bank");
      await expect(
        page.getByTestId(`card-freeze-${cardId}`),
        "the customer's button is disabled",
      ).toBeDisabled();
      await expect(
        page.getByTestId(`card-bank-frozen-${cardId}`),
        "a note says why",
      ).toBeVisible();
    });

    await test.step("the Admin unfreezes it, and the customer sees Active", async () => {
      await dialog.getByTestId(`bank-user-card-freeze-${cardId}`).click();
      await expect(
        dialog.getByTestId(`bank-user-card-status-${cardId}`),
        "the Admin let it go",
      ).toHaveText("Active");
      await page.reload();
      await expect(
        page.getByTestId(`card-status-${cardId}`),
        "the customer's card is Active again",
      ).toHaveText("Active");
      await expect(
        page.getByTestId(`card-freeze-${cardId}`),
        "and their button works again",
      ).toBeEnabled();
    });

    await adminContext.close();
  });
});
