// @vitest-environment-options {"url":"https://itm.ebaydesc.com/itmdesc/366731036386"}
import { expect, it, vi } from "vitest";
import { EBAY_DESCRIPTION_FRAME } from "../shared/ebayDescription";
import { listenForEbayDescription } from "./ebayDescriptionFrame";

it("only rewrites the listed item’s safe description and restores the original text", () => {
  document.body.innerHTML = `<p>Premium quality stainless steel 600ml bottle.</p>
    <p>Ships from within the United States.</p><p>Contact us at seller@example.test.</p>`;
  const original = document.body.innerHTML;
  const listeners: Array<(message: unknown, sender: unknown, reply: (value: unknown) => void) => void> = [];
  vi.stubGlobal("chrome", { runtime: { onMessage: { addListener: (listener: typeof listeners[number]) => listeners.push(listener) } } });
  try {
    listenForEbayDescription("366731036386");
    const send = (operation: object, itemId = "366731036386"): unknown => {
      let result: unknown;
      listeners[0]?.({ type: EBAY_DESCRIPTION_FRAME, itemId, operation }, {}, (value) => { result = value; });
      return result;
    };
    expect(send({ action: "scan" }, "100000000001")).toBeUndefined();
    const scan = send({ action: "scan" }) as { token: string; lines: string[] };
    expect(scan.lines).toEqual(["Premium quality stainless steel 600ml bottle."]);
    expect(send({ action: "apply", token: scan.token, lines: ["stainless steel 750ml bottle."] })).toBeNull();
    expect(send({ action: "apply", token: scan.token, lines: ["stainless steel 600ml bottle."] }))
      .toEqual({ lines: ["stainless steel 600ml bottle."] });
    send({ action: "restore", token: scan.token });
    expect(document.body.innerHTML).toBe(original);
  } finally {
    vi.unstubAllGlobals();
  }
});
