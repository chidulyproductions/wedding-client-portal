import { assertEquals } from "jsr:@std/assert@1";
import { addDays, afterSaveNotes, copyDoc, courtesyLine, editDoc, formNumber, newDoc, nextPackage, packageState } from "../../assets/admin/estimate-maker-logic.js";

const usd = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
const pro = { label: "Pro", items: [{ name: "x", qty: 1, unitPrice: 10 }], discounts: [], total: 10, deposit: 5, subhead: null, memo: null,
  issued_on: "2056-01-01", expires_on: "2056-01-31", kind: "estimate", published_at: "x" };

Deno.test("a new package: next name, good for 30 days, deposit follows half", () => {
  assertEquals(addDays("2056-12-15", 30), "2057-01-14");
  assertEquals([nextPackage([]), nextPackage(["basic "]), nextPackage(["Pro", "Basic"]), nextPackage(["Basic", "Advanced", "Pro"])], ["Basic", "Advanced", "Advanced", ""]);
  const d = newDoc(["Basic"], "2056-12-15");
  assertEquals([d.label, d.issued_on, d.expires_on, d.deposit], ["Advanced", "2056-12-15", "2057-01-14", null]);
});
Deno.test("a copy gets today's dates and never shares lines with the original", () => {
  const c = copyDoc(pro, ["Pro"], "2056-12-15");
  assertEquals([c.label, c.issued_on, c.deposit, c.memo], ["Basic", "2056-12-15", null, ""]);
  c.items[0].name = "changed";
  assertEquals(pro.items[0].name, "x");
  assertEquals(copyDoc({ ...pro, deposit: 3 }, [], "2056-12-15").deposit, 3);
});
Deno.test("editing keeps the dates and a typed deposit", () => {
  const d = editDoc({ ...pro, deposit: 4 });
  assertEquals([d.issued_on, d.expires_on, d.deposit, d.subhead], ["2056-01-01", "2056-01-31", 4, ""]);
  assertEquals(editDoc({ ...pro, total: 10.01, deposit: 5.01 }).deposit, null);
});
Deno.test("courtesy discount is the item's amount, taken off", () => {
  assertEquals(courtesyLine({ name: "uplights", qty: 8, unitPrice: 40 }), { name: "discount", description: "uplights (complimentary)", qty: 1, unitPrice: -320 });
  assertEquals(courtesyLine({ name: "", qty: null, unitPrice: null }).unitPrice, 0);
});
Deno.test("formNumber never turns a blank or junk into 0", () => {
  assertEquals([formNumber(""), formNumber("abc"), formNumber("0"), formNumber("-40.5"), formNumber(null)], [null, null, 0, -40.5, null]);
});
Deno.test("packageState", () => {
  assertEquals([packageState({ ...pro, published_at: null }, "2056-01-05"), packageState(pro, "2056-01-31"), packageState(pro, "2056-02-01"), packageState({ ...pro, kind: "invoice" }, "2057-01-01")],
    ["draft, not shown yet", "shown, good until 2056-01-31", "EXPIRED 2056-01-31", "their invoice"]);
});
Deno.test("afterSaveNotes: a paid balance and a contract with another fee are called out", () => {
  const inv = (total) => ({ ...pro, kind: "invoice", total });
  const paid = [{ kind: "balance", paid_on: "2056-01-01" }];
  assertEquals(afterSaveNotes({ before: inv(10), after: inv(15), payments: paid, contractFee: "$15.00", usd }).length, 1);
  assertEquals(afterSaveNotes({ before: inv(10), after: inv(8), payments: paid, usd })[0].includes("$2.00 more"), true);
  assertEquals(afterSaveNotes({ before: inv(10), after: inv(15), payments: [], contractFee: "$10.00", usd })[0].includes("Reissue"), true);
  assertEquals(afterSaveNotes({ before: null, after: pro, payments: [], usd }), []);
});
