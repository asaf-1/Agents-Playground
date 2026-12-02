// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The shared test password (a plain value).
import { PASSWORD } from "../../../framework/helpers/bank";
// Sign-up and log-out through the page.
import {
  logOutWithMenu,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// Signing up, in and out, used only through the page
// (md/plans/ui-only-tests-plan.md, Part A+, A20), in every direction: the Sign
// up form's own errors, a wrong password and then the right one on the Log in
// form, and a signed-out visitor sent to log in and brought back to the page
// they asked for. Screens: Sign up, Log in, Profile, Transfer.

test.describe("Sign up and log in (UI only)", { tag: "@ui-only" }, () => {
  // Create account with nothing filled in: every field says what it needs.
  test("the Sign up form names every missing field before sending", async ({
    page,
  }) => {
    expected(
      "an empty Create account: the name, email, password and terms rules under their fields; still on Sign up",
    );

    await test.step("open Sign up and press Create account with nothing filled in", async () => {
      await page.goto("/app/signup");
      await page.getByTestId("signup-submit").click();
    });

    await test.step("read the errors under the fields", async () => {
      for (const [field, message] of [
        ["fullName", "Enter your full name (2 to 80 characters)."],
        ["email", "Enter a valid email address."],
        [
          "password",
          "Use at least 8 characters, with at least one letter and one number.",
        ],
        ["acceptTerms", "Accept the terms to create an account."],
      ]) {
        await expect(
          page.getByTestId(`signup-${field}-error`),
          `the ${field} rule is named under it`,
        ).toHaveText(message);
      }
      await expect(page, "the page stays on Sign up").toHaveURL(
        /\/app\/signup$/,
      );
      fact("refused", "every field empty");
    });
  });

  // Log out, a wrong password, then the right one.
  test("after Log out, a wrong password is refused on the Log in form and the right one signs in", async ({
    page,
  }) => {
    expected(
      "Log out from the menu; a wrong password: 'Wrong email or password.' and still on Log in; the right one lands on the profile with the email",
    );

    let email = "";
    await test.step("sign up with the form, then log out from the menu", async () => {
      email = await signUpWithForm(page, "Forgetful Person");
      await logOutWithMenu(page);
    });

    await test.step("log in with a wrong password", async () => {
      await page.goto("/app/login");
      await page.getByTestId("login-email").fill(email);
      await page.getByTestId("login-password").fill("not-the-password1");
      await page.getByTestId("login-submit").click();
      await expect(
        page.getByTestId("login-error"),
        "the form shows the bank's refusal",
      ).toHaveText("Wrong email or password.");
      await expect(page, "still on Log in").toHaveURL(/\/app\/login$/);
    });

    await test.step("log in with the right password", async () => {
      await page.getByTestId("login-password").fill(PASSWORD);
      await page.getByTestId("login-submit").click();
      await expect(
        page.getByTestId("profile-email"),
        "the profile shows who is signed in",
      ).toHaveText(email);
    });
  });

  // Asked to log in on the way to a page, then taken to that page.
  test("a signed-out visitor who opens Transfer is asked to log in and lands back on Transfer", async ({
    page,
  }) => {
    expected(
      "signed out, Transfer shows the log-in card; its Log in opens the form with next=/bank/transfer; signing in lands on the transfer form",
    );

    let email = "";
    await test.step("sign up with the form, then log out from the menu", async () => {
      email = await signUpWithForm(page, "Returning Sender");
      await logOutWithMenu(page);
    });

    await test.step("open Transfer: the page asks to log in", async () => {
      await page.goto("/app/bank/transfer");
      await expect(
        page.getByTestId("signin-prompt"),
        "a signed-out visitor gets the log-in card",
      ).toBeVisible();
      await expect(
        page.getByTestId("transfer-form"),
        "and no transfer form",
      ).toHaveCount(0);
    });

    await test.step("press Log in and sign in with the form", async () => {
      await page.getByTestId("signin-prompt-login").click();
      await expect(page, "the Log in form remembers where to go").toHaveURL(
        /\/app\/login\?next=%2Fbank%2Ftransfer$/,
      );
      await page.getByTestId("login-email").fill(email);
      await page.getByTestId("login-password").fill(PASSWORD);
      await page.getByTestId("login-submit").click();
    });

    await test.step("the visitor lands back on Transfer", async () => {
      await expect(page, "signing in goes back to Transfer").toHaveURL(
        /\/app\/bank\/transfer$/,
      );
      await expect(
        page.getByTestId("transfer-form"),
        "the transfer form is ready",
      ).toBeVisible();
    });
  });
});
