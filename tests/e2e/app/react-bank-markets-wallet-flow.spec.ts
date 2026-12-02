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
// Sign-up through the form, the accounts as the Bank page shows them, and
// money read back off the page.
import {
  accountsOnPage,
  centsOf,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The exchange, used only through the page (md/plans/ui-only-tests-plan.md,
// Part A+, A17), in every direction: buy a coin from its market page, see it
// in the portfolio, swap it in the wallet, and send it to another customer,
// who sees it arrive. Screens: Markets, a coin's page, Portfolio, Wallet,
// Bank, the bell.

// Buys $500 of Bitcoin on its market page, from the first account. Returns
// the total the quote charged, as the page printed it.
async function buyBitcoin(page: Page): Promise<string> {
  await page.goto("/app/markets");
  await page.getByTestId("market-link-BTC").click();
  await expect(page, "the BTC row opens Bitcoin's page").toHaveURL(
    /\/app\/markets\/BTC$/,
  );
  await page.getByTestId("trade-amount").fill("500");
  await page.getByTestId("trade-quote").click();
  const total = await page.getByTestId("trade-quote-total").innerText();
  await page.getByTestId("trade-confirm").click();
  await expect(
    page.getByTestId("trade-done"),
    "the page says the coin was bought",
  ).toContainText("Bought");
  fact("bought for", total);
  return total;
}

test.describe("Markets and wallet (UI only)", { tag: "@ui-only" }, () => {
  // Buy, hold, swap: the money leaves the bank, the portfolio shows each coin.
  test("buy Bitcoin on its market page, see it in the portfolio and the bank, and swap some into Ether", async ({
    page,
  }) => {
    expected(
      "the quote totals $500.00; Bought; Checking down by that total with 'Bought BTC' in the activity; the portfolio holds BTC with the trade; a 0.001 BTC swap says Swapped and the portfolio holds ETH too",
    );

    const [checking] =
      await test.step("sign up with the form and read Checking", async () => {
        await signUpWithForm(page, "Coin Curious");
        return accountsOnPage(page);
      });

    let total = "";
    await test.step("buy $500 of Bitcoin from its market page", async () => {
      total = await buyBitcoin(page);
      expect(total, "the quote spends the $500 asked").toBe("$500.00");
    });

    await test.step("the Bank page shows the money gone and the purchase", async () => {
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "Checking is down by the quote's total",
      ).toHaveText(usd(centsOf(checking.balance) - centsOf(total)));
      await expect(
        page.getByTestId("bank-activity"),
        "the activity names the purchase",
      ).toContainText("Bought BTC");
    });

    await test.step("the portfolio holds Bitcoin and lists the trade", async () => {
      await page.goto("/app/portfolio");
      await expect(
        page.getByTestId("portfolio-cost"),
        "what was paid is the quote's total",
      ).toHaveText(total);
      await expect(
        page.getByTestId("position-BTC"),
        "a Bitcoin position",
      ).toBeVisible();
      await expect(
        page.getByTestId("trades-table"),
        "the trade is listed",
      ).toContainText("Bought");
    });

    await test.step("swap 0.001 BTC into ETH in the wallet", async () => {
      await page.goto("/app/wallet");
      await page.getByTestId("swap-from").selectOption("BTC");
      await page.getByTestId("swap-into").selectOption("ETH");
      await page.getByTestId("swap-amount").fill("0.001");
      await page.getByTestId("swap-check").click();
      await expect(
        page.getByTestId("swap-gets"),
        "the preview says how much Ether comes back",
      ).toContainText("ETH");
      await page.getByTestId("swap-confirm").click();
      await expect(
        page.getByTestId("swap-done"),
        "the page says it was swapped",
      ).toContainText("Swapped");
    });

    await test.step("the portfolio holds Ether too", async () => {
      await page.goto("/app/portfolio");
      await expect(
        page.getByTestId("position-ETH"),
        "an Ether position from the swap",
      ).toBeVisible();
      await expect(
        page.getByTestId("position-BTC"),
        "and still some Bitcoin",
      ).toBeVisible();
    });
  });

  // Send: the sender checks and sends; the receiver is told and holds it.
  test("send Bitcoin from the wallet to another customer, who is told and holds it", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "the receiver's BTC address read off their Wallet; the preview shows 0.001 BTC with a fee and a total; 'Sent 0.001 BTC' and a Sent row; the receiver's bell 'Received 0.001 BTC' and a BTC position",
    );
    const receiverContext = await browser.newContext({ baseURL });
    const receiver = await receiverContext.newPage();

    let address = "";
    await test.step("the receiver signs up and reads their BTC address", async () => {
      await signUpWithForm(receiver, "Coin Receiver");
      await receiver.goto("/app/wallet");
      address = await receiver.getByTestId("wallet-address-BTC").innerText();
      fact("to address", address);
    });

    await test.step("the sender signs up and buys Bitcoin", async () => {
      await signUpWithForm(page, "Coin Sender");
      await buyBitcoin(page);
    });

    await test.step("the sender checks the send, then sends", async () => {
      await page.goto("/app/wallet");
      await page.getByTestId("send-to").fill(address);
      await page.getByTestId("send-amount").fill("0.001");
      await page.getByTestId("send-memo").fill("for coffee");
      await page.getByTestId("send-check").click();
      await expect(
        page.getByTestId("send-amount-parsed"),
        "the preview reads the amount back",
      ).toHaveText("0.001 BTC");
      await expect(
        page.getByTestId("send-fee"),
        "and shows a fee",
      ).toContainText("BTC");
      await page.getByTestId("send-confirm").click();
      await expect(
        page.getByTestId("send-done"),
        "the page says it was sent",
      ).toContainText("Sent 0.001 BTC");
      await expect(
        page.getByTestId("sends-table"),
        "the sends list it",
      ).toContainText("Sent");
    });

    await test.step("the receiver is told and holds the Bitcoin", async () => {
      await receiver.goto("/app/portfolio");
      await receiver.getByTestId("notif-bell").click();
      await expect(
        receiver.locator('[data-testid^="notif-item-"]').first(),
        "the bell says what arrived",
      ).toContainText("Received 0.001 BTC");
      await receiver.keyboard.press("Escape");
      await expect(
        receiver.getByTestId("position-BTC"),
        "the portfolio holds the Bitcoin",
      ).toBeVisible();
    });

    await receiverContext.close();
  });
});
