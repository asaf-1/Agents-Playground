// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The type of a browser page.
import type { Page } from "@playwright/test";
// Money the way the pages print it (a plain formatter; it calls nothing).
import { usd } from "../../../framework/helpers/bank";
// Sign-up through the form, the accounts as the Bank page shows them, money
// read back off the page, and the id at the end of a test id.
import {
  accountsOnPage,
  centsOf,
  idFromTestId,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The Requests page used only through the page (md/plans/ui-only-tests-plan.md,
// Parts A3 and A11), in every direction: the form's own errors, the payer's
// Pay dialog cancelled, the asker's Cancel, the payer paying, and the payer
// declining. Two customers means two browsers, each signed up with the form;
// the payer's account number is read off their Bank page.

// The asker, on their own page, asks for an amount from the payer's account
// number and sees "Sent". Returns the request's id from the "You asked" row.
async function askWithForm(
  page: Page,
  payerNumber: string,
  amount: string,
  memo: string,
): Promise<string> {
  await page.goto("/app/bank/requests");
  await page.getByTestId("request-from").fill(payerNumber);
  await page.getByTestId("request-amount").fill(amount);
  await page.getByTestId("request-memo").fill(memo);
  await page.getByTestId("request-submit").click();
  await expect(
    page.getByTestId("request-sent"),
    "the form says the request was sent, with its amount",
  ).toContainText(`$${amount}`);
  // A new customer's "You asked" table holds this one request.
  const row = page.locator('[data-testid^="outgoing-row-"]');
  await expect(row, "You asked lists one request").toHaveCount(1);
  const id = await idFromTestId(row, "outgoing-row-");
  fact("requestId", id);
  return id;
}

test.describe("Requests form (UI only)", { tag: "@ui-only" }, () => {
  // Sending the form empty: the page names both fields before anything is
  // sent.
  test("the request form names a missing account number and a missing amount", async ({
    page,
  }) => {
    expected(
      "an empty Send request: the number rule and the amount rule under their fields; nothing asked",
    );

    await test.step("sign up with the form and open Requests", async () => {
      await signUpWithForm(page, "Empty Asker");
      await page.goto("/app/bank/requests");
      await expect(
        page.getByTestId("outgoing-empty"),
        "a new customer has asked nobody",
      ).toHaveText("You haven't asked anyone yet.");
    });

    await test.step("press Send request with the fields empty", async () => {
      await page.getByTestId("request-submit").click();
    });

    await test.step("read the errors under the fields", async () => {
      await expect(
        page.getByTestId("request-from-error"),
        "the account number's rule is named under it",
      ).toHaveText("Enter an account number like PB-1234-5678.");
      await expect(
        page.getByTestId("request-amount-error"),
        "the amount's rule, with an example in the customer's format",
      ).toHaveText("Enter an amount like 25.00.");
      await expect(
        page.getByTestId("request-sent"),
        "nothing was sent",
      ).toHaveCount(0);
      await expect(
        page.getByTestId("outgoing-empty"),
        "You asked is still empty",
      ).toBeVisible();
      fact("refused", "empty account number, empty amount");
    });
  });

  // The payer opens Pay, changes their mind, and cancels: the request still
  // waits and no balance moves on either side.
  test("the payer cancels the Pay dialog and no money moves", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the payer's row Waiting; the Pay dialog names the asker and $12.34; Cancel closes it; still Waiting; both customers' balances as before",
    );
    const payerContext = await browser.newContext({ baseURL });
    const payer = await payerContext.newPage();

    // Both customers, and their balances before anything happens.
    let payerBefore: string[] = [];
    let askerBefore: string[] = [];
    let payerNumber = "";
    await test.step("the payer and the asker sign up with the form", async () => {
      await signUpWithForm(payer, "Careful Payer");
      const payerAccounts = await accountsOnPage(payer);
      payerNumber = payerAccounts[0].number;
      payerBefore = payerAccounts.map((a) => a.balance);
      await signUpWithForm(page, "Hopeful Asker");
      askerBefore = (await accountsOnPage(page)).map((a) => a.balance);
      fact("payer number", payerNumber);
    });

    let requestId = "";
    await test.step("the asker asks the payer for $12.34", async () => {
      requestId = await askWithForm(page, payerNumber, "12.34", "Lunch");
    });

    await test.step("the payer opens Pay, reads it, and presses Cancel", async () => {
      await payer.goto("/app/bank/requests");
      await expect(
        payer.getByTestId("incoming-table"),
        "Asked of you lists the request",
      ).toBeVisible();
      await expect(
        payer.getByTestId(`incoming-status-${requestId}`),
        "the request waits for the payer",
      ).toHaveText("Waiting");
      await payer.getByTestId(`request-pay-${requestId}`).click();
      const dialog = payer.getByTestId("request-pay-dialog");
      await expect(
        dialog,
        "the dialog names who asked and how much",
      ).toContainText("Pay Hopeful Asker $12.34?");
      await payer.getByTestId("request-pay-cancel").click();
      await expect(dialog, "Cancel closes the dialog").toBeHidden();
      await expect(
        payer.getByTestId(`incoming-status-${requestId}`),
        "the request still waits after Cancel",
      ).toHaveText("Waiting");
    });

    await test.step("both Bank pages show the same balances as before", async () => {
      const payerAfter = (await accountsOnPage(payer)).map((a) => a.balance);
      const askerAfter = (await accountsOnPage(page)).map((a) => a.balance);
      expect(payerAfter, "no money left the payer's accounts").toEqual(
        payerBefore,
      );
      expect(askerAfter, "no money reached the asker's accounts").toEqual(
        askerBefore,
      );
    });

    await payerContext.close();
  });

  // The asker takes the request back: both sides see it Cancelled, and
  // neither can act on it any more.
  test("the asker cancels their request and both tables show it Cancelled", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the asker's row Waiting with Cancel; after Cancel it is Cancelled with no button; the payer's row Cancelled with no Pay",
    );
    const payerContext = await browser.newContext({ baseURL });
    const payer = await payerContext.newPage();

    let payerNumber = "";
    await test.step("the payer and the asker sign up with the form", async () => {
      await signUpWithForm(payer, "Asked Payer");
      payerNumber = (await accountsOnPage(payer))[0].number;
      await signUpWithForm(page, "Second Thoughts");
      fact("payer number", payerNumber);
    });

    let requestId = "";
    await test.step("the asker asks the payer for $40.00", async () => {
      requestId = await askWithForm(page, payerNumber, "40.00", "Tickets");
      await expect(
        page.getByTestId(`outgoing-status-${requestId}`),
        "the asker's request waits",
      ).toHaveText("Waiting");
    });

    await test.step("the asker presses Cancel on their request", async () => {
      await page.getByTestId(`request-cancel-${requestId}`).click();
      await expect(
        page.getByTestId(`outgoing-status-${requestId}`),
        "the asker sees it Cancelled",
      ).toHaveText("Cancelled");
      await expect(
        page.getByTestId(`request-cancel-${requestId}`),
        "a cancelled request has no Cancel button",
      ).toHaveCount(0);
      await expect(
        page.getByTestId("outgoing-table"),
        "You asked still lists it",
      ).toContainText("Tickets");
    });

    await test.step("the payer's Asked of you shows it Cancelled, with no Pay", async () => {
      await payer.goto("/app/bank/requests");
      await expect(
        payer.getByTestId(`incoming-status-${requestId}`),
        "the payer sees the same request Cancelled",
      ).toHaveText("Cancelled");
      await expect(
        payer.getByTestId(`request-pay-${requestId}`),
        "a cancelled request can't be paid",
      ).toHaveCount(0);
      await expect(
        payer.getByTestId("incoming-table"),
        "Asked of you still lists it",
      ).toContainText("Tickets");
    });

    await payerContext.close();
  });

  // The payer is told, pays from the dialog, and the money moves: Paid on
  // both sides, and the asker is told too.
  test("the payer pays: Paid on both sides, the money moved, and the asker is told", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the payer's bell 1 'asked you for money'; Pay now closes the dialog, Paid; the payer's Checking -2550, the asker's Checking +2550; the asker's row Paid and their bell 'Your request was paid'",
    );
    const payerContext = await browser.newContext({ baseURL });
    const payer = await payerContext.newPage();

    // Both customers' Checking, as their Bank pages show it first.
    let payerChecking = { id: "", number: "", balance: "" };
    let askerChecking = { id: "", number: "", balance: "" };
    await test.step("the payer and the asker sign up with the form", async () => {
      await signUpWithForm(payer, "Paying Friend");
      [payerChecking] = await accountsOnPage(payer);
      await signUpWithForm(page, "Dinner Host");
      [askerChecking] = await accountsOnPage(page);
    });

    let requestId = "";
    await test.step("the asker asks the payer for $25.50", async () => {
      requestId = await askWithForm(
        page,
        payerChecking.number,
        "25.50",
        "Dinner",
      );
    });

    await test.step("the payer is told, and pays from the dialog", async () => {
      await payer.goto("/app/bank/requests");
      await expect(
        payer.getByTestId("notif-count"),
        "the payer's bell counts the request",
      ).toHaveText("1");
      await payer.getByTestId("notif-bell").click();
      await expect(
        payer.locator('[data-testid^="notif-item-"]').first(),
        "the bell says who asked",
      ).toContainText("Dinner Host asked you for money");
      await payer.keyboard.press("Escape");
      await payer.getByTestId(`request-pay-${requestId}`).click();
      await payer.getByTestId("request-pay-confirm").click();
      await expect(
        payer.getByTestId("request-pay-dialog"),
        "Pay now closes the dialog",
      ).toHaveCount(0);
      await expect(
        payer.getByTestId(`incoming-status-${requestId}`),
        "the payer sees it Paid",
      ).toHaveText("Paid");
    });

    await test.step("the payer's Checking is down by the amount", async () => {
      await payer.goto("/app/bank");
      await expect(
        payer.getByTestId(`account-balance-${payerChecking.id}`),
        "$25.50 left the payer's Checking",
      ).toHaveText(usd(centsOf(payerChecking.balance) - 2_550));
    });

    await test.step("the asker sees Paid, is told, and has the money", async () => {
      await page.goto("/app/bank/requests");
      await expect(
        page.getByTestId(`outgoing-status-${requestId}`),
        "the asker sees it Paid",
      ).toHaveText("Paid");
      await page.getByTestId("notif-bell").click();
      await expect(
        page.locator('[data-testid^="notif-item-"]').first(),
        "the asker's bell says it was paid",
      ).toContainText("Your request was paid");
      await page.keyboard.press("Escape");
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${askerChecking.id}`),
        "$25.50 reached the asker's Checking",
      ).toHaveText(usd(centsOf(askerChecking.balance) + 2_550));
    });

    await payerContext.close();
  });

  // The payer says no: Declined on both sides, the asker is told, and no
  // money moves.
  test("the payer declines: Declined on both sides, the asker is told, no money moves", async ({
    page,
    browser,
    baseURL,
  }) => {
    // One of the longest UI-only tests (9.2 s on the PC): three times the
    // usual limit, so a slower GitHub runner doesn't cut it off.
    test.slow();
    expected(
      "Decline makes the payer's row Declined with no Pay; the asker's row Declined and their bell 'Your request was declined'; both Checking balances as before",
    );
    const payerContext = await browser.newContext({ baseURL });
    const payer = await payerContext.newPage();

    let payerChecking = { id: "", number: "", balance: "" };
    let askerChecking = { id: "", number: "", balance: "" };
    await test.step("the payer and the asker sign up with the form", async () => {
      await signUpWithForm(payer, "Busy Friend");
      [payerChecking] = await accountsOnPage(payer);
      await signUpWithForm(page, "Optimist");
      [askerChecking] = await accountsOnPage(page);
    });

    let requestId = "";
    await test.step("the asker asks the payer for $60.00", async () => {
      requestId = await askWithForm(page, payerChecking.number, "60.00", "Gym");
    });

    await test.step("the payer presses Decline", async () => {
      await payer.goto("/app/bank/requests");
      await payer.getByTestId(`request-decline-${requestId}`).click();
      await expect(
        payer.getByTestId(`incoming-status-${requestId}`),
        "the payer sees it Declined",
      ).toHaveText("Declined");
      await expect(
        payer.getByTestId(`request-pay-${requestId}`),
        "a declined request can't be paid",
      ).toHaveCount(0);
    });

    await test.step("the asker sees Declined and is told", async () => {
      await page.goto("/app/bank/requests");
      await expect(
        page.getByTestId(`outgoing-status-${requestId}`),
        "the asker sees it Declined",
      ).toHaveText("Declined");
      await page.getByTestId("notif-bell").click();
      await expect(
        page.locator('[data-testid^="notif-item-"]').first(),
        "the asker's bell says it was declined",
      ).toContainText("Your request was declined");
      await page.keyboard.press("Escape");
    });

    await test.step("neither Checking balance moved", async () => {
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${askerChecking.id}`),
        "the asker got nothing",
      ).toHaveText(askerChecking.balance);
      await payer.goto("/app/bank");
      await expect(
        payer.getByTestId(`account-balance-${payerChecking.id}`),
        "the payer paid nothing",
      ).toHaveText(payerChecking.balance);
    });

    await payerContext.close();
  });
});
