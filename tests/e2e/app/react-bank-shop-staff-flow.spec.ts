// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The demo Admin's email (a plain value).
import { DEMO } from "../../../framework/helpers/bank";
// Sign-up and staff sign-in through the forms, and the accounts as the Bank
// page shows them.
import {
  accountsOnPage,
  signInStaffWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// The shop from both sides, used only through the page
// (md/plans/ui-only-tests-plan.md, Part A+, A14): the customer buys, the demo
// Admin finds the order on Shop orders, packs it and refunds it, and the
// customer sees each step, is told in the bell, and gets the money back.
// Screens: the product page, Cart, the order page, Shop orders (list and one
// order), Notifications, Bank. Like every shop test, it owns its product,
// sku-008 (no other test uses it), and the Admin sets its stock first.

// The product this file owns.
const SKU = "sku-008";

test.describe("Shop back office (UI only)", { tag: "@ui-only" }, () => {
  test("the customer buys, the Admin packs and refunds on Shop orders, and the customer sees each step and the money back", async ({
    page,
    browser,
    baseURL,
  }) => {
    // One of the longest UI-only tests (12.6 s on the PC): three times the
    // usual limit, so a slower GitHub runner doesn't cut it off.
    test.slow();
    expected(
      "sku-008 stocked; the order Placed; the Admin finds it under Placed with the customer's name, Mark packed -> Packed, Refund -> Refunded; the customer sees Packed, then Refunded, Notifications 'packed' and 'refunded', and Checking back where it started",
    );
    fact("product", SKU);
    const adminContext = await browser.newContext({ baseURL });
    const admin = await adminContext.newPage();

    await test.step("the Admin signs in with the form and stocks the product", async () => {
      await signInStaffWithForm(admin, DEMO.admin);
      await admin.goto(`/app/products/${SKU}`);
      await admin.getByTestId("restock-stock").fill("10");
      await admin.getByTestId("restock-save").click();
      await expect(
        admin.getByTestId("restock-saved"),
        "the stock is set",
      ).toHaveText("Stock set to 10.");
    });

    // The customer's Checking before buying: the refund must bring it back.
    const [checking] =
      await test.step("the customer signs up and reads Checking", async () => {
        await signUpWithForm(page, "Gear Collector");
        return accountsOnPage(page);
      });

    let orderId = "";
    let orderNumber = "";
    await test.step("the customer buys one and lands on the order", async () => {
      await page.goto(`/app/products/${SKU}`);
      await page.getByTestId("buy-quantity").fill("1");
      await page.getByTestId("buy-add").click();
      await page.getByTestId("buy-go-cart").click();
      await page.getByTestId("cart-pay").click();
      await expect(
        page.getByTestId("shop-order-status"),
        "the new order is Placed",
      ).toHaveText("Placed");
      orderId = page.url().split("/shop/orders/")[1];
      orderNumber = await page.getByTestId("shop-order-number").innerText();
      fact("order", `${orderNumber} (${orderId})`);
    });

    await test.step("the Admin finds it under Placed on Shop orders and opens it", async () => {
      await admin.goto("/app/admin/shop-orders");
      await expect(
        admin.getByTestId("staff-shop-filter-placed"),
        "Shop orders starts on Placed",
      ).toHaveAttribute("aria-pressed", "true");
      await admin.getByTestId(`staff-shop-order-link-${orderId}`).click();
      await expect(
        admin.getByTestId("shop-order-customer"),
        "the staff order page names the customer",
      ).toContainText("Gear Collector");
    });

    await test.step("the Admin marks it packed", async () => {
      await admin.getByTestId("staff-shop-order-advance").click();
      await admin.getByTestId("staff-shop-order-confirm").click();
      await expect(
        admin.getByTestId("shop-order-status"),
        "the order is Packed for staff",
      ).toHaveText("Packed");
    });

    await test.step("the customer sees Packed", async () => {
      await page.reload();
      await expect(
        page.getByTestId("shop-order-status"),
        "the customer's order page says Packed",
      ).toHaveText("Packed");
    });

    await test.step("the Admin refunds it", async () => {
      await admin.getByTestId("staff-shop-order-refund").click();
      await admin.getByTestId("staff-shop-order-confirm").click();
      await expect(
        admin.getByTestId("shop-order-status"),
        "the order is Refunded for staff",
      ).toHaveText("Refunded");
      await expect(
        admin.getByTestId("staff-shop-order-note"),
        "no actions are left",
      ).toHaveText("This order was refunded.");
    });

    await test.step("the customer sees Refunded, is told both steps, and has the money back", async () => {
      await page.reload();
      await expect(
        page.getByTestId("shop-order-status"),
        "the customer's order page says Refunded",
      ).toHaveText("Refunded");
      await page.goto("/app/notifications");
      const list = page.getByTestId("notifications-list");
      await expect(list, "told it was packed").toContainText(
        `Order ${orderNumber} packed`,
      );
      await expect(list, "told it was refunded").toContainText(
        `Order ${orderNumber} refunded`,
      );
      await page.goto("/app/bank");
      await expect(
        page.getByTestId(`account-balance-${checking.id}`),
        "Checking is back where it was before buying",
      ).toHaveText(checking.balance);
    });

    await adminContext.close();
  });
});
