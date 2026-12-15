import { assertEquals } from "jsr:@std/assert@1";
import {
  canChoose, chosenEstimate, defaultDeposit, estimatePayload, estimatesCardLine, lineItems,
  orderEstimates, visibleEstimates,
} from "../../assets/portal/estimates-logic.js";

const list = [
  { id: "p", label: "Pro", total: 5000, deposit: 2500, sort: 3 },
  { id: "b", label: "Basic", total: 2000, deposit: 1000, sort: 1 },
  { id: "a", label: "Advanced", total: 3500, deposit: 1750, sort: 2 },
];

Deno.test("orderEstimates by sort", () => assertEquals(orderEstimates(list).map((e) => e.id), ["b", "a", "p"]));

Deno.test("visibleEstimates: all while quoted, only the pick after", () => {
  assertEquals(visibleEstimates(list, "quoted", "p").length, 3);
  assertEquals(visibleEstimates(list, "booked", "p").map((e) => e.id), ["p"]);
  assertEquals(visibleEstimates(list, "booked", null), []);
});

Deno.test("canChoose only while quoted", () => {
  assertEquals(canChoose("quoted"), true);
  assertEquals(canChoose("booked"), false);
});

Deno.test("chosenEstimate", () => {
  assertEquals(chosenEstimate(list, "a").label, "Advanced");
  assertEquals(chosenEstimate(list, null), null);
});

Deno.test("estimatesCardLine", () => {
  assertEquals(estimatesCardLine([], null, "quoted"), null);
  assertEquals(estimatesCardLine(list, null, "quoted"), "3 packages to compare");
  assertEquals(estimatesCardLine([list[0]], null, "quoted"), "1 package to look at");
  assertEquals(estimatesCardLine(list, "p", "booked"), "You chose Pro");
  assertEquals(estimatesCardLine(list, null, "booked"), null);
  // A package pulled from a Wave invoice is labelled "Your package" already.
  assertEquals(estimatesCardLine([{ id: "w", label: "Your package", total: 5000 }], "w", "booked"), "Package chosen: $5,000.00");
});

Deno.test("defaultDeposit is half, to the cent", () => {
  assertEquals(defaultDeposit(2521), 1260.5);
  assertEquals(defaultDeposit(0.01), 0.01);
});

Deno.test("estimatePayload", () => {
  assertEquals(estimatePayload({ label: " Pro ", total: "5000", deposit: "2500" }),
    { ok: true, row: { label: "Pro", total: 5000, deposit: 2500 } });
  assertEquals(estimatePayload({ label: "", total: "5000", deposit: "2500" }).ok, false);
  assertEquals(estimatePayload({ label: "Pro", total: "abc", deposit: "2500" }).ok, false);
  assertEquals(estimatePayload({ label: "Pro", total: "5000", deposit: "6000" }).ok, false);
});

Deno.test("lineItems: amounts are qty × price, discounts on their own lines", () => {
  const r = lineItems({
    items: [
      { name: "PA Speaker", description: "Powered speaker", qty: 4, unitPrice: 250 },
      { name: "Dance party", description: "", qty: 1, unitPrice: 1000.5 },
    ],
    discounts: [{ name: "bonus uplights", amount: 200 }],
  });
  assertEquals(r.items.map((i) => [i.name, i.description, i.qty, i.amount]), [
    ["PA Speaker", "Powered speaker", 4, 1000], ["Dance party", "", 1, 1000.5],
  ]);
  assertEquals(r.subtotal, 2000.5);
  assertEquals(r.discounts, [{ name: "bonus uplights", amount: 200 }]);
});

Deno.test("lineItems: a typed estimate has none; junk rows are dropped", () => {
  assertEquals(lineItems({ label: "Pro" }), { items: [], discounts: [], subtotal: 0 });
  assertEquals(lineItems({ items: "nope", discounts: null }).items, []);
  const r = lineItems({
    items: [null, { name: "x", qty: "two", unitPrice: 5 }, { description: "No name", qty: "2", unitPrice: "5" }],
    discounts: [{ name: "", amount: 0 }, { amount: "15" }],
  });
  assertEquals(r.items, [{ name: "No name", description: "", qty: 2, unitPrice: 5, amount: 10 }]);
  assertEquals(r.discounts, [{ name: "Discount", amount: 15 }]);
});
