import { assertEquals } from "jsr:@std/assert@1";
import { signState, verifyState } from "./oauth_state.ts";

const secret = "test-secret";
const t0 = 1_800_000_000_000;

Deno.test("a state the server signed verifies within ten minutes", async () => {
  const s = await signState(secret, t0);
  assertEquals(await verifyState(secret, s, t0 + 9 * 60_000), true);
});

Deno.test("an expired state is refused", async () => {
  const s = await signState(secret, t0);
  assertEquals(await verifyState(secret, s, t0 + 11 * 60_000), false);
});

Deno.test("a state signed with another key, tampered or missing is refused", async () => {
  const s = await signState("other", t0);
  assertEquals(await verifyState(secret, s, t0), false);
  const good = await signState(secret, t0);
  const [n, exp, mac] = good.split(".");
  assertEquals(await verifyState(secret, `${n}.${Number(exp) + 999999}.${mac}`, t0), false);
  assertEquals(await verifyState(secret, null, t0), false);
  assertEquals(await verifyState(secret, "garbage", t0), false);
});
