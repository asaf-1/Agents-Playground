// Node's file reader, for the downloaded statement.
import { readFile } from "node:fs/promises";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// Money the way the pages print it (a plain formatter; it calls nothing).
import { usd } from "../../../framework/helpers/bank";
// Sign-up through the form, the accounts as the Bank page shows them, and
// money read back off the page.
import {
  accountsOnPage,
  centsOf,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// One account's own page (/app/bank/accounts/:id), used only through the page
// (md/plans/ui-only-tests-plan.md, Part A+, A10): money added on the Bank page
// shows in its balance, its history and its CSV statement; a new account opens
// with its starting amount; and another customer's account address says it
// doesn't exist.

test.describe("Account page (UI only)", { tag: "@ui-only" }, () => {
  // Add funds on the Bank page, then the account page and its statement.
  test("money added on the Bank page shows on the account page and in its CSV statement", async ({
    page,
  }) => {
    expected(
      "the $1,000 button raises Checking by 100000; its page shows the new balance and an 'Added funds' line of $1,000.00; the CSV has that line with the new balance and the same closing Total",
    );

    await test.step("sign up with the form", async () => {
      await signUpWithForm(page, "Statement Reader");
    });

    const [checking] =
      await test.step("read Checking on the Bank page", async () => {
        return accountsOnPage(page);
      });
    const after = centsOf(checking.balance) + 100_000;
    fact("balance after", after);

    await test.step("Add funds on Checking with the $1,000 button", async () => {
      await page.getByTestId(`account-add-funds-${checking.id}`).click();
      await page.getByTestId("add-funds-quick-1000").click();
      await page.getByTestId("add-funds-submit").click();
      await expect(
        page.getByTestId("add-funds-dialog"),
        "the dialog closes when the money is in",
      ).toHaveCount(0);
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "Checking's card shows $1,000 more",
      ).toHaveText(usd(after));
    });

    await test.step("open Checking's page: the balance and the history line", async () => {
      await page.getByTestId(`account-view-${checking.id}`).click();
      await expect(
        page.getByTestId("account-balance"),
        "the account page shows the same balance",
      ).toHaveText(usd(after));
      const line = page
        .locator('[data-testid^="history-row-"]')
        .filter({ hasText: "Added funds" });
      await expect(line, "one 'Added funds' line").toHaveCount(1);
      await expect(line, "for $1,000.00").toContainText("$1,000.00");
    });

    await test.step("download the statement and read it", async () => {
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByTestId("statement-download").click(),
      ]);
      expect(
        download.suggestedFilename(),
        "the file is named after the account",
      ).toMatch(new RegExp(`^statement-${checking.number}-.+\\.csv$`));
      const csv = await readFile(await download.path(), "utf8");
      const balance = (after / 100).toFixed(2);
      expect(csv, "the statement has its header").toContain(
        "Date (UTC),Description,Memo,Type,Amount,Balance",
      );
      expect(csv, "the deposit line with the new balance").toContain(
        `Added funds,,deposit,1000.00,${balance}`,
      );
      expect(csv, "the closing Total is the balance on the page").toMatch(
        new RegExp(`Total,,,,${balance},\r\n$`),
      );
      fact("statement", download.suggestedFilename());
    });
  });

  // A third account, opened from the Bank page, has its own page.
  test("a new account opened on the Bank page starts with its amount on its own page", async ({
    page,
  }) => {
    expected(
      "a third card 'Holiday fund' with $500.00; the total up by 50000; its page shows $500.00 and an 'Opening deposit' line",
    );

    await test.step("sign up with the form", async () => {
      await signUpWithForm(page, "Account Opener");
    });

    const total =
      await test.step("read the total on the Bank page", async () => {
        await accountsOnPage(page);
        return centsOf(await page.getByTestId("bank-total").innerText());
      });

    await test.step("open a savings account named Holiday fund with $500", async () => {
      await page.getByTestId("bank-open-account").click();
      await page.getByTestId("open-account-kind").selectOption("savings");
      await page.getByTestId("open-account-name").fill("Holiday fund");
      await page.getByTestId("open-account-amount").fill("500");
      await page.getByTestId("open-account-submit").click();
      await expect(
        page.getByTestId("open-account-dialog"),
        "the dialog closes",
      ).toHaveCount(0);
      const cards = page.locator('[data-testid^="bank-account-card-"]');
      await expect(cards, "a third account card").toHaveCount(3);
      await expect(cards.last(), "named Holiday fund").toContainText(
        "Holiday fund",
      );
      await expect(
        page.getByTestId("bank-total"),
        "the total is up by $500",
      ).toHaveText(usd(total + 50_000));
    });

    await test.step("open the new account's page", async () => {
      const accounts = await accountsOnPage(page);
      const holiday = accounts[accounts.length - 1];
      fact("new account", `${holiday.number} ${holiday.balance}`);
      await page.getByTestId(`account-view-${holiday.id}`).click();
      await expect(
        page.getByTestId("account-balance"),
        "the new account holds $500.00",
      ).toHaveText("$500.00");
      await expect(
        page.getByTestId("history-table"),
        "its history starts with the opening deposit",
      ).toContainText("Opening deposit");
    });
  });

  // An account is only its owner's: someone else gets "no such account".
  test("another customer's account address says there's no such account", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the owner's Checking page shows its balance; the same address for another customer: 'There's no such account.' and no balance",
    );
    const ownerContext = await browser.newContext({ baseURL });
    const owner = await ownerContext.newPage();

    let address = "";
    await test.step("the owner signs up and opens their Checking page", async () => {
      await signUpWithForm(owner, "Private Owner");
      const [checking] = await accountsOnPage(owner);
      await owner.getByTestId(`account-view-${checking.id}`).click();
      await expect(
        owner.getByTestId("account-balance"),
        "the owner sees their balance",
      ).toHaveText(checking.balance);
      address = new URL(owner.url()).pathname;
      fact("address", address);
    });

    await test.step("another customer signs up and opens the same address", async () => {
      await signUpWithForm(page, "Nosy Neighbour");
      await page.goto(address);
      await expect(
        page.getByTestId("account-not-found"),
        "the page says the account doesn't exist for them",
      ).toContainText("There's no such account.");
      await expect(
        page.getByTestId("account-balance"),
        "no balance is shown",
      ).toHaveCount(0);
    });

    await ownerContext.close();
  });
});
