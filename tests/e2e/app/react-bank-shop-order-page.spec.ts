// Node's random UUID, for an order address nobody has.
import { randomUUID } from "node:crypto";
// Playwright's test tools, with the [RESULT] block printed after every test.
import {
  expect,
  expected,
  fact,
  test,
} from "../../../framework/fixtures/resultBlock";
// The demo Admin's email.
import { DEMO } from "../../../framework/helpers/bank";
// Sign-up and staff sign-in through the forms, and the id at the end of a
// test id.
import {
  idFromTestId,
  signInStaffWithForm,
  signUpWithForm,
} from "../../../framework/helpers/bankUi";

// A shop order's own page (/app/shop/orders/:id), used only through the page
// (md/plans/ui-only-tests-plan.md, Part A4). Shop stock is shared by everyone,
// so, like every shop test, this one owns a product of its own, sku-007 (no
// other test uses it), and the demo Admin sets its stock first, here from the
// product page's restock panel instead of the API.

// The product this file owns.
const SKU = "sku-007";

test.describe("Shop order page (UI only)", { tag: "@ui-only" }, () => {
  // Bought through the shop, the order opens on its own page; My orders
  // leads back to it.
  test("an order bought in the shop opens on its own page and My orders leads back to it", async ({
    page,
    browser,
    baseURL,
  }) => {
    expected(
      "sku-007 stocked to 10; Pay opens the order page, Placed, total = the product page's price; My orders lists it; its link opens the same order",
    );
    fact("product", SKU);

    // The demo Admin, in their own browser, stocks the product.
    await test.step("the demo Admin signs in with the form and sets the stock to 10", async () => {
      const adminContext = await browser.newContext({ baseURL });
      const admin = await adminContext.newPage();
      await signInStaffWithForm(admin, DEMO.admin);
      await admin.goto(`/app/products/${SKU}`);
      await admin.getByTestId("restock-stock").fill("10");
      await admin.getByTestId("restock-save").click();
      await expect(
        admin.getByTestId("restock-saved"),
        "the restock panel confirms the new stock",
      ).toHaveText("Stock set to 10.");
      await adminContext.close();
    });

    await test.step("a customer signs up with the form", async () => {
      await signUpWithForm(page, "Order Page Shopper");
    });

    // The price comes from the page, never from the test.
    let price = "";
    await test.step("the customer adds one to the cart from the product page", async () => {
      await page.goto(`/app/products/${SKU}`);
      price = await page.getByTestId("buy-your-price").innerText();
      fact("price", price);
      await page.getByTestId("buy-quantity").fill("1");
      await page.getByTestId("buy-add").click();
      await expect(
        page.getByTestId("buy-added"),
        "the panel says one was added",
      ).toContainText("Added 1");
    });

    await test.step("the customer pays from the cart", async () => {
      await page.getByTestId("buy-go-cart").click();
      await expect(
        page.getByTestId("cart-total"),
        "the cart totals one at the product page's price",
      ).toHaveText(price);
      await page.getByTestId("cart-pay").click();
    });

    // Pay opens the order's own page.
    let orderId = "";
    let orderNumber = "";
    await test.step("the order opens on its own page", async () => {
      await expect(page, "Pay opens the order's own address").toHaveURL(
        /\/app\/shop\/orders\/[0-9a-f-]{36}$/,
      );
      orderId = page.url().split("/shop/orders/")[1];
      await expect(
        page.getByTestId("shop-order-page"),
        "the order page is shown",
      ).toBeVisible();
      await expect(
        page.getByTestId("shop-order-status"),
        "a new order is Placed",
      ).toHaveText("Placed");
      await expect(
        page.getByTestId("shop-order-total"),
        "the order's total is the price paid",
      ).toHaveText(price);
      orderNumber = await page.getByTestId("shop-order-number").innerText();
      fact("order", `${orderNumber} (${orderId})`);
    });

    await test.step("My orders, from the breadcrumb, lists the order", async () => {
      await page.getByTestId("shop-order-back").click();
      await expect(page, "the breadcrumb goes to My orders").toHaveURL(
        /\/app\/shop\/orders$/,
      );
      const row = page.locator('[data-testid^="shop-order-row-"]');
      await expect(row, "My orders lists one order").toHaveCount(1);
      expect(
        await idFromTestId(row, "shop-order-row-"),
        "the listed order is the one just bought",
      ).toBe(orderId);
    });

    await test.step("the order's link opens the same order again", async () => {
      await page.getByTestId(`shop-order-link-${orderId}`).click();
      await expect(
        page.getByTestId("shop-order-number"),
        "the same order number",
      ).toHaveText(orderNumber);
      await expect(
        page.getByTestId("shop-order-status"),
        "still Placed",
      ).toHaveText("Placed");
    });
  });

  // An order address nobody has: the bank's own message, and a way back.
  test("an order address that doesn't exist shows the bank's error", async ({
    page,
  }) => {
    expected(
      "a made-up order id: 'There's no such order.'; My orders from the breadcrumb, with no orders",
    );
    const missing = randomUUID();
    fact("order id", missing);

    await test.step("sign up with the form", async () => {
      await signUpWithForm(page, "Lost Order");
    });

    await test.step("open an order address that doesn't exist", async () => {
      await page.goto(`/app/shop/orders/${missing}`);
      await expect(
        page.getByTestId("shop-order-error"),
        "the page shows the bank's answer",
      ).toHaveText("There's no such order.");
      await expect(
        page.getByTestId("shop-order-status"),
        "no order is shown",
      ).toHaveCount(0);
    });

    await test.step("the breadcrumb goes back to My orders", async () => {
      await page.getByTestId("shop-order-back").click();
      await expect(
        page.getByTestId("shop-orders-empty"),
        "a new customer has no orders",
      ).toBeVisible();
    });
  });
});
