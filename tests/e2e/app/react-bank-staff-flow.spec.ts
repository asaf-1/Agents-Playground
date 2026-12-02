// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The demo Admin's email and the shared test password (plain values).
import { DEMO, PASSWORD } from "../../../framework/helpers/bank";
// Sign-up, sign-in and log-out through the page, the accounts as the Bank
// page shows them, and a customer found on Bank users.
import {
  accountsOnPage,
  findOnBankUsers,
  logOutWithMenu,
  signInStaffWithForm,
  signInWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The staff screens, used only through the page
// (md/plans/ui-only-tests-plan.md, Part A+, A16), in both directions: the
// demo Admin locks a customer on Bank users and the customer's Log in form
// refuses them; the Admin unlocks and they get in again; the Audit log lists
// both changes; and Books checks the customer's accounts. Screens: Bank users,
// Log in, Audit log, Books.

test.describe("Staff screens (UI only)", { tag: "@ui-only" }, () => {
  test("the Admin locks a customer and the Log in form refuses them, unlocks them and they get in, and the Audit log and Books show it", async ({
    page,
    browser,
    baseURL,
  }) => {
    // One of the longest UI-only tests (11 s on the PC): three times the
    // usual limit, so a slower GitHub runner doesn't cut it off.
    test.slow();
    expected(
      "Locked on Bank users; the customer's Log in says 'This account is locked.'; Active again and the customer signs in; the Audit log has 2 staff.user_update lines for them; Books lists none of their accounts as out of balance",
    );

    // The customer signs up, notes their Checking number, and logs out.
    let email = "";
    let checkingNumber = "";
    await test.step("the customer signs up, then logs out from the menu", async () => {
      email = await signUpWithForm(page, "Lockable Person");
      checkingNumber = (await accountsOnPage(page))[0].number;
      await logOutWithMenu(page);
    });

    const adminContext = await browser.newContext({ baseURL });
    const admin = await adminContext.newPage();

    let userId = "";
    await test.step("the Admin finds the customer on Bank users and locks them", async () => {
      await signInStaffWithForm(admin, DEMO.admin);
      userId = await findOnBankUsers(admin, email);
      await admin.getByTestId(`admin-actions-${userId}`).click();
      await admin.getByTestId(`admin-toggle-${userId}`).click();
      await expect(
        admin.getByTestId(`admin-status-${userId}`),
        "Bank users shows the customer Locked",
      ).toHaveText("Locked");
    });

    await test.step("the customer's Log in form refuses them", async () => {
      await page.goto("/app/login");
      await page.getByTestId("login-email").fill(email);
      await page.getByTestId("login-password").fill(PASSWORD);
      await page.getByTestId("login-submit").click();
      await expect(
        page.getByTestId("login-error"),
        "the form says the account is locked",
      ).toHaveText("This account is locked.");
      await expect(page, "still on Log in").toHaveURL(/\/app\/login$/);
    });

    await test.step("the Admin unlocks them", async () => {
      await admin.getByTestId(`admin-actions-${userId}`).click();
      await admin.getByTestId(`admin-toggle-${userId}`).click();
      await expect(
        admin.getByTestId(`admin-status-${userId}`),
        "Bank users shows the customer Active again",
      ).toHaveText("Active");
    });

    await test.step("the customer signs in with the form", async () => {
      await signInWithForm(page, email);
    });

    await test.step("the Audit log lists both changes to this customer", async () => {
      await admin.goto("/app/admin/audit");
      await admin.getByTestId("audit-action").selectOption("staff.user_update");
      await admin.getByTestId("audit-apply").click();
      const mine = admin.getByTestId("audit-row").filter({
        has: admin.getByTestId("audit-row-target").getByText(userId),
      });
      await expect(
        mine,
        "one line for the lock and one for the unlock",
      ).toHaveCount(2);
      await expect(
        mine.first().getByTestId("audit-row-action"),
        "each line names the staff action",
      ).toHaveText("staff.user_update");
    });

    // Other specs arm planted faults that put some accounts out of balance on
    // purpose, so the whole bank's verdict can be either; this customer's own
    // account never is.
    await test.step("Books opens and lists none of this customer's accounts as out of balance", async () => {
      await admin.goto("/app/admin/books");
      await expect(
        admin.getByTestId("books-summary"),
        "the Books summary is shown",
      ).toBeVisible();
      await expect(
        admin.getByTestId("books-verdict"),
        "it gives a verdict",
      ).toHaveText(/^(Balanced|Out of balance)$/);
      await expect(
        admin.getByTestId(`books-row-${checkingNumber}`),
        "the customer's Checking adds up",
      ).toHaveCount(0);
      fact("checking", checkingNumber);
    });

    await adminContext.close();
  });
});
