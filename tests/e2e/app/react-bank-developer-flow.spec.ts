// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// Sign-up through the form, the accounts as the Bank page shows them, and the
// id at the end of a test id.
import {
  accountsOnPage,
  idFromTestId,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The developer screens, used only through the page
// (md/plans/ui-only-tests-plan.md, Part A+, A19): the GraphQL explorer runs a
// query for the signed-in customer, and an API key is made, shown once, and
// revoked. Using a key from outside the browser is an API test
// (react-bank-keys.spec.ts); here only the page is read. Screens: GraphQL,
// Developer.

test.describe("Developer screens (UI only)", { tag: "@ui-only" }, () => {
  // The explorer answers with the customer's own accounts.
  test("the GraphQL explorer runs a query for the signed-in customer and shows their accounts", async ({
    page,
  }) => {
    expected(
      "the explorer opens on an accounts query; Run shows 'No errors' and both account numbers from the Bank page",
    );

    const accounts =
      await test.step("sign up with the form and read the account numbers", async () => {
        await signUpWithForm(page, "Query Writer");
        return accountsOnPage(page);
      });

    await test.step("open the explorer: it starts on an accounts query", async () => {
      await page.goto("/app/graphql");
      await expect(
        page.getByTestId("graphql-query"),
        "the first example asks for accounts",
      ).toContainText("accounts");
    });

    await test.step("press Run and read the answer", async () => {
      await page.getByTestId("graphql-run").click();
      await expect(
        page.getByTestId("graphql-result-status"),
        "the answer has no errors",
      ).toHaveText("No errors");
      for (const account of accounts) {
        await expect(
          page.getByTestId("graphql-response"),
          `the answer has ${account.name}'s number`,
        ).toContainText(account.number);
      }
    });
  });

  // A key is shown once, listed by its prefix, and can be revoked.
  test("an API key is made on the Developer page, shown once, listed by its prefix, and revoked", async ({
    page,
  }) => {
    expected(
      "no keys at first; a pbk_ token with a Bearer example; the row has the name, the prefix and Read only, never the token; Done hides the token; Revoke marks it Revoked with no button",
    );

    await test.step("sign up with the form and open Developer", async () => {
      await signUpWithForm(page, "Key Maker");
      await page.goto("/app/developer");
      await expect(
        page.getByTestId("keys-empty"),
        "a new customer has no keys",
      ).toBeVisible();
    });

    // The token is read off the page; it is never printed.
    let token = "";
    await test.step("make a read-only key", async () => {
      await page.getByTestId("key-name").fill("Script on my laptop");
      await page.getByTestId("key-scope").selectOption("read");
      await page.getByTestId("key-create").click();
      token = (await page.getByTestId("key-token").innerText()).trim();
      expect(token, "the token has the pbk_ shape").toMatch(
        /^pbk_[A-Za-z0-9_-]{32}$/,
      );
      await expect(
        page.getByTestId("key-example"),
        "an example shows how to send it",
      ).toContainText(`Bearer ${token}`);
    });

    let keyId = "";
    await test.step("the list knows the key by its prefix, never the token", async () => {
      const row = page.locator('[data-testid^="key-row-"]').first();
      await expect(row, "the row has the key's name").toContainText(
        "Script on my laptop",
      );
      await expect(row, "and the token's first 12 characters").toContainText(
        `${token.slice(0, 12)}…`,
      );
      await expect(row, "and its scope").toContainText("Read only");
      await expect(
        page.getByTestId("keys-list"),
        "the list never shows the whole token",
      ).not.toContainText(token);
      keyId = await idFromTestId(row, "key-row-");
      fact("keyId", keyId);
    });

    await test.step("Done hides the token for good", async () => {
      await page.getByTestId("key-token-done").click();
      await expect(
        page.getByTestId("key-token"),
        "the token is gone from the page",
      ).toHaveCount(0);
      await page.reload();
      await expect(
        page.getByTestId("key-token"),
        "and doesn't come back after a reload",
      ).toHaveCount(0);
    });

    await test.step("Revoke marks the key Revoked", async () => {
      await page.getByTestId(`key-revoke-${keyId}`).click();
      await expect(
        page.getByTestId(`key-status-${keyId}`),
        "the row says Revoked",
      ).toHaveText("Revoked");
      await expect(
        page.getByTestId(`key-revoke-${keyId}`),
        "a revoked key has no Revoke button",
      ).toHaveCount(0);
    });
  });
});
