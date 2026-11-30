// @vitest-environment-options {"url":"https://itm.ebaydesc.com/itmdesc/366731036386"}
import { expect, it, vi } from "vitest";
import { EBAY_DESCRIPTION_FRAME } from "../shared/ebayDescription";
import { listenForEbayDescription } from "./ebayDescriptionFrame";

it("only rewrites the listed item’s safe description and restores the original text", () => {
  const long = "This insulated bottle uses a stainless steel inner wall and has a removable cap. The finish is silver and the carry handle sits above the lid. Measurements are taken with the lid attached. The neck has a round opening, suitable for pouring into a cup.";
  document.body.innerHTML = `<p><b>Premium quality</b> stainless steel <strong>600ml</strong> bottle.<br>Holds 600ml.</p>
    <table><tbody><tr><td><span>Insulated steel</span> shell</td></tr></tbody></table><p>${long}</p>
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
    const unchanged = ["Holds 600ml.", "Insulated steel shell", long];
    expect(long.length).toBeGreaterThan(220);
    expect(scan.lines).toEqual(["Premium quality stainless steel 600ml bottle.", ...unchanged]);
    expect(send({ action: "apply", token: scan.token, lines: ["stainless steel 750ml bottle.", ...unchanged] })).toBeNull();
    const bold = document.querySelector("b");
    expect(send({ action: "apply", token: scan.token, lines: ["stainless steel 600ml bottle.", ...unchanged] }))
      .toEqual({ lines: ["stainless steel 600ml bottle.", ...unchanged] });
    expect(document.querySelector("b")).toBe(bold);
    expect(document.querySelector("br")).toBeTruthy();
    send({ action: "restore", token: scan.token });
    expect(document.body.innerHTML).toBe(original);
  } finally {
    vi.unstubAllGlobals();
  }
});
