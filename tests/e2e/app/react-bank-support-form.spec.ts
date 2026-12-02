// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The type of a browser page.
import type { Page } from "@playwright/test";
// Sign-up and sign-in through the forms, the accounts as the Bank page shows
// them, and the id at the end of a test id.
import {
  accountsOnPage,
  idFromTestId,
  signInStaffWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The Support form, the customer's ticket list, and the staff inbox, used only
// through the page (md/plans/ui-only-tests-plan.md, Parts A2 and A12), in
// every direction: customer to staff and back, a report from an account's
// history, and someone else's ticket. Every customer signs up with the form,
// staff sign in with the Log in form, and every check reads the screen: no
// test here calls the API.

// The customer sends a ticket from the Support form and lands on it. Returns
// the ticket's id, the end of its address.
async function sendTicket(
  page: Page,
  subject: string,
  message: string,
): Promise<string> {
  await page.goto("/app/support");
  await page.getByTestId("ticket-subject").fill(subject);
  await page.getByTestId("ticket-body").fill(message);
  await page.getByTestId("ticket-submit").click();
  await expect(
    page.getByTestId("ticket-status"),
    "the ticket opens, Open",
  ).toHaveText("Open");
  const id = page.url().split("/support/")[1];
  fact("ticketId", id);
  return id;
}

test.describe("Support form (UI only)", { tag: "@ui-only" }, () => {
  // A ticket written on the Support page opens on its own page and is listed
  // under "Your tickets".
  test("a ticket opened from the Support form shows in the customer's list", async ({
    page,
  }) => {
    expected(
      "no tickets at first; Send opens the ticket, Open, with the message; back on Support the list names it, Open",
    );
    const subject = "My card was charged twice";
    const message = "I see the same coffee twice on my statement.";
    fact("subject", subject);

    await test.step("sign up with the form", async () => {
      await signUpWithForm(page, "Ticket Writer");
    });

    await test.step("open Support: no tickets yet", async () => {
      await page.goto("/app/support");
      await expect(
        page.getByTestId("tickets-empty"),
        "a new customer has no tickets",
      ).toHaveText("No tickets yet.");
    });

    // Send opens the ticket's own page; its id is the end of the address.
    let ticketId = "";
    await test.step("write a subject and a message, press Send to support", async () => {
      await page.getByTestId("ticket-subject").fill(subject);
      await page.getByTestId("ticket-body").fill(message);
      await page.getByTestId("ticket-submit").click();
      await expect(page, "Send opens the ticket's own page").toHaveURL(
        /\/app\/support\/[^/?]+$/,
      );
      ticketId = page.url().split("/support/")[1];
      fact("ticketId", ticketId);
      await expect(
        page.getByTestId("ticket-status"),
        "a new ticket is Open",
      ).toHaveText("Open");
      await expect(
        page.getByTestId("ticket-thread"),
        "the ticket holds the message as written",
      ).toContainText(message);
    });

    await test.step("go back to Support: the ticket is in the list", async () => {
      // The breadcrumb's Support link, above the ticket.
      await page
        .getByRole("navigation", { name: "Breadcrumb" })
        .getByRole("link", { name: "Support" })
        .click();
      await expect(
        page.getByTestId("tickets-list"),
        "Your tickets lists the new ticket by its subject",
      ).toContainText(subject);
      await expect(
        page.getByTestId(`ticket-link-${ticketId}`),
        "the list links to the same ticket",
      ).toHaveText(subject);
      await expect(
        page.getByTestId("tickets-empty"),
        "the empty note is gone",
      ).toHaveCount(0);
    });
  });

  // Sending the form empty: the bank names both fields, and no ticket opens.
  test("the Support form names a missing subject and a missing message", async ({
    page,
  }) => {
    expected(
      "an empty Send: the subject and message rules under their fields; still on Support with no tickets",
    );

    await test.step("sign up with the form and open Support", async () => {
      await signUpWithForm(page, "Blank Ticket");
      await page.goto("/app/support");
      await expect(
        page.getByTestId("tickets-empty"),
        "no tickets before sending",
      ).toBeVisible();
    });

    await test.step("press Send to support with both fields empty", async () => {
      await page.getByTestId("ticket-submit").click();
    });

    await test.step("read the errors under the fields", async () => {
      await expect(
        page.getByTestId("ticket-subject-error"),
        "the subject's rule is named under the subject",
      ).toHaveText("Write a subject of 3 to 120 characters.");
      await expect(
        page.getByTestId("ticket-body-error"),
        "the message's rule is named under the message",
      ).toHaveText("Write a message of 3 to 2,000 characters.");
      await expect(page, "the page stays on Support").toHaveURL(
        /\/app\/support$/,
      );
      await expect(
        page.getByTestId("tickets-empty"),
        "no ticket was opened",
      ).toBeVisible();
      fact("refused", "empty subject, empty message");
    });
  });

  // The customer writes, Support answers from the inbox, and the customer
  // reads the answer. Each person has their own browser.
  test("staff answer from the inbox, and the customer reads the answer on the ticket page", async ({
    page,
    browser,
    baseURL,
  }) => {
    // One of the longest UI-only tests (10.1 s on the PC): three times the
    // usual limit, so a slower GitHub runner doesn't cut it off.
    test.slow();
    expected(
      "the ticket Open in the inbox's Open filter; after the reply it is Answered, under Answered and not under Open; the customer reads the reply, Answered",
    );
    const reply = "We refunded the second charge. It shows in 2 days.";

    // The customer's ticket, sent from the form.
    let ticketId = "";
    await test.step("the customer signs up and sends a ticket", async () => {
      await signUpWithForm(page, "Waiting Customer");
      await page.goto("/app/support");
      await page
        .getByTestId("ticket-subject")
        .fill("Refund for a double charge");
      await page
        .getByTestId("ticket-body")
        .fill("Please refund the second charge.");
      await page.getByTestId("ticket-submit").click();
      await expect(
        page.getByTestId("ticket-status"),
        "the ticket opens, Open",
      ).toHaveText("Open");
      ticketId = page.url().split("/support/")[1];
      fact("ticketId", ticketId);
    });

    // Support, in a browser of their own.
    const staffContext = await browser.newContext({ baseURL });
    const staff = await staffContext.newPage();

    await test.step("Support signs in with the Log in form and opens the inbox", async () => {
      await signInStaffWithForm(staff);
      await staff.goto("/app/admin/support");
      await expect(
        staff.getByTestId("inbox-filter-open"),
        "the inbox starts on the Open filter",
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        staff.getByTestId("inbox-table"),
        "the inbox lists open tickets",
      ).toBeVisible();
      await expect(
        staff.getByTestId(`inbox-status-${ticketId}`),
        "the customer's ticket is listed as Open",
      ).toHaveText("Open");
    });

    await test.step("Support opens the ticket and sends a reply", async () => {
      await staff.getByTestId(`inbox-open-${ticketId}`).click();
      await expect(
        staff.getByTestId("ticket-reply-form"),
        "staff get a reply box on a customer's ticket",
      ).toBeVisible();
      await staff.getByTestId("ticket-reply").fill(reply);
      await staff.getByTestId("ticket-reply-send").click();
      await expect(
        staff.getByTestId("ticket-status"),
        "a staff reply makes the ticket Answered",
      ).toHaveText("Answered");
    });

    // A fresh inbox: Answered lists the ticket, Open no longer does.
    await test.step("Support filters the inbox: Answered has it, Open doesn't", async () => {
      await staff.goto("/app/admin/support");
      await staff.getByTestId("inbox-filter-answered").click();
      await expect(
        staff.getByTestId(`inbox-status-${ticketId}`),
        "the Answered filter lists the ticket as Answered",
      ).toHaveText("Answered");
      await staff.getByTestId("inbox-filter-open").click();
      await expect(
        staff.getByTestId("inbox-filter-open"),
        "the Open filter is picked",
      ).toHaveAttribute("aria-pressed", "true");
      await expect(
        staff.getByTestId("inbox-table").or(staff.getByTestId("inbox-empty")),
        "the Open list has loaded",
      ).toBeVisible();
      await expect(
        staff.getByTestId(`inbox-row-${ticketId}`),
        "an answered ticket is no longer under Open",
      ).toHaveCount(0);
    });

    await test.step("the customer reloads the ticket and reads the answer", async () => {
      await page.reload();
      await expect(
        page.getByTestId("ticket-thread"),
        "the customer sees Support's reply",
      ).toContainText(reply);
      await expect(
        page.getByTestId("ticket-status"),
        "the customer sees the ticket Answered",
      ).toHaveText("Answered");
      // The reply's bubble says it came from Support.
      const bubbles = page.locator('[data-testid^="ticket-message-"]');
      await expect(
        bubbles,
        "two messages: the question and the reply",
      ).toHaveCount(2);
      await expect(
        bubbles.last(),
        "the reply is marked as from Support",
      ).toContainText("· Support");
      fact(
        "last message",
        await idFromTestId(bubbles.last(), "ticket-message-"),
      );
    });

    await staffContext.close();
  });

  // Back the other way: the customer answers staff, the ticket goes back to
  // the queue, and staff close it.
  test("the customer replies after staff answer, it is Open again for staff, and Mark solved shows Solved to the customer", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "staff reply: Answered; the customer replies: Open again, listed under Open; Mark solved: Solved for staff and for the customer, with no Mark solved button left",
    );
    let ticketId = "";
    await test.step("the customer signs up and sends a ticket", async () => {
      await signUpWithForm(page, "Talkative Customer");
      ticketId = await sendTicket(
        page,
        "Card not arrived",
        "My new card hasn't come yet.",
      );
    });

    const staffContext = await browser.newContext({ baseURL });
    const staff = await staffContext.newPage();

    await test.step("Support answers it", async () => {
      await signInStaffWithForm(staff);
      await staff.goto(`/app/support/${ticketId}`);
      await staff.getByTestId("ticket-reply").fill("It was posted on Monday.");
      await staff.getByTestId("ticket-reply-send").click();
      await expect(
        staff.getByTestId("ticket-status"),
        "the staff reply makes it Answered",
      ).toHaveText("Answered");
    });

    await test.step("the customer reads the answer and replies", async () => {
      await page.reload();
      await expect(
        page.getByTestId("ticket-thread"),
        "the customer sees the answer",
      ).toContainText("posted on Monday");
      await page.getByTestId("ticket-reply").fill("Thanks, I'll wait.");
      await page.getByTestId("ticket-reply-send").click();
      await expect(
        page.getByTestId("ticket-status"),
        "a customer reply sends it back to Open",
      ).toHaveText("Open");
    });

    await test.step("Support finds it under Open again and marks it solved", async () => {
      await staff.goto("/app/admin/support");
      await expect(
        staff.getByTestId(`inbox-status-${ticketId}`),
        "the inbox's Open filter lists it again",
      ).toHaveText("Open");
      await staff.getByTestId(`inbox-open-${ticketId}`).click();
      await staff.getByTestId("ticket-solve").click();
      await expect(
        staff.getByTestId("ticket-status"),
        "Mark solved makes it Solved",
      ).toHaveText("Solved");
      await expect(
        staff.getByTestId("ticket-solve"),
        "a solved ticket has no Mark solved button",
      ).toHaveCount(0);
    });

    await test.step("the customer sees it Solved", async () => {
      await page.reload();
      await expect(
        page.getByTestId("ticket-status"),
        "the customer sees Solved",
      ).toHaveText("Solved");
      await expect(
        page.locator('[data-testid^="ticket-message-"]'),
        "the whole conversation: three messages",
      ).toHaveCount(3);
    });

    await staffContext.close();
  });

  // From an account's history to Support: the ticket is about that line.
  test("Report a problem on a history line opens Support about that transaction", async ({
    page,
  }) => {
    expected(
      "the first Checking line's menu, Report a problem: Support says it is about 'Opening deposit'; Send opens a ticket about the transaction 'Opening deposit'",
    );

    await test.step("sign up with the form and open Checking's page", async () => {
      await signUpWithForm(page, "Puzzled Saver");
      const [checking] = await accountsOnPage(page);
      await page.getByTestId(`account-view-${checking.id}`).click();
    });

    await test.step("open the first line's menu and pick Report a problem", async () => {
      await page.locator('[data-testid^="history-actions-"]').first().click();
      await page.locator('[data-testid^="history-report-"]').first().click();
      await expect(
        page.getByTestId("ticket-about"),
        "the Support form names the transaction",
      ).toContainText("Opening deposit");
    });

    await test.step("write the message and send", async () => {
      await page
        .getByTestId("ticket-body")
        .fill("Where does this money come from?");
      await page.getByTestId("ticket-submit").click();
      await expect(
        page.getByTestId("ticket-transaction"),
        "the ticket is about that transaction",
      ).toContainText("Opening deposit");
      await expect(
        page.getByTestId("ticket-status"),
        "the new ticket is Open",
      ).toHaveText("Open");
    });
  });

  // A ticket is only its customer's (and staff's): anyone else gets "no such
  // ticket".
  test("another customer's ticket address says there's no such ticket", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the owner's ticket opens for them; the same address for another customer: 'There's no such ticket.', no conversation and no reply box",
    );
    const ownerContext = await browser.newContext({ baseURL });
    const owner = await ownerContext.newPage();

    let ticketId = "";
    await test.step("the owner signs up and sends a ticket", async () => {
      await signUpWithForm(owner, "Private Writer");
      ticketId = await sendTicket(owner, "Private matter", "Only for staff.");
    });

    await test.step("another customer signs up and opens the same address", async () => {
      await signUpWithForm(page, "Curious Reader");
      await page.goto(`/app/support/${ticketId}`);
      await expect(
        page.getByTestId("ticket-not-found"),
        "the page says the ticket doesn't exist for them",
      ).toContainText("There's no such ticket.");
      await expect(
        page.getByTestId("ticket-thread"),
        "no conversation is shown",
      ).toHaveCount(0);
      await expect(
        page.getByTestId("ticket-reply-form"),
        "no reply box",
      ).toHaveCount(0);
    });

    await ownerContext.close();
  });
});
