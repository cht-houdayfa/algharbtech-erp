import { describe, expect, it } from "vitest";
import { addToCart, cartTotal, parseAmount, readSale, settle } from "./pos-query";

describe("till", () => {
  it("totals the cart with discounts", () => {
    let cart = addToCart([], { id: 1, name: "Thé", price: 60 });
    cart = addToCart(cart, { id: 1, name: "Thé", price: 60 });
    cart = addToCart(cart, { id: 2, name: "Sucre", price: 9.9 });
    expect(cart.map((l) => l.qty)).toEqual([2, 1]);
    cart[0] = { ...cart[0], discount: 10 };
    expect(cartTotal(cart)).toBe(117.9);
  });
  it("gives change in cash only", () => {
    expect(settle(108, [{ methodId: 2, type: "bank", amount: 100 }, { methodId: 1, type: "cash", amount: 20 }])).toEqual({ paid: 120, due: 0, change: 12, ok: true });
    expect(settle(108, [{ methodId: 2, type: "bank", amount: 120 }]).ok).toBe(false);
    expect(settle(108, [{ methodId: 1, type: "cash", amount: 50 }])).toEqual({ paid: 50, due: 58, change: 0, ok: false });
    expect(settle(0, []).ok).toBe(false);
  });
  it("reads the sale", () => {
    expect(readSale(JSON.stringify([{ productId: 1, qty: 2, discount: 10 }]), JSON.stringify([{ methodId: 3, amount: 200 }, { methodId: 4, amount: 0 }])))
      .toEqual({ lines: [{ product_id: 1, qty: 2, discount: 10 }], payments: [{ method_id: 3, amount: 200 }] });
    expect(readSale("[]", "[]")).toEqual({ error: "empty" });
    expect(readSale(JSON.stringify([{ productId: 1, qty: 0 }]), "[]")).toEqual({ error: "qty" });
    expect(readSale(JSON.stringify([{ productId: 1, qty: 1 }]), "[]")).toEqual({ error: "payment" });
    expect(parseAmount("1 250,50")).toBe(1250.5);
    expect(parseAmount("")).toBeNaN();
  });
});
