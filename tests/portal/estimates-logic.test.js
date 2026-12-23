import { assertEquals } from "jsr:@std/assert@1";
import {
  canChoose, chosenEstimate, defaultDeposit, estimatePayload, estimatesCardLine,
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
