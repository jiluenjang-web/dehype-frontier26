import { ebayDescriptionItem, EBAY_DESCRIPTION_FRAME, isEbayDescriptionOperation } from "../shared/ebayDescription";
import { visibleProductText } from "../adapters/taiwanProductReader";
import { usableTaiwanRewrite } from "../adapters/taiwanNeutralization";

export function listenForEbayDescription(itemId: string): void {
  let token = "";
  let lines: { node: Text; original: string; value: string; replacement?: string }[] = [];
  const restore = () => {
    for (const line of lines) if (line.node.data === line.replacement) line.node.data = line.original;
    token = "";
    lines = [];
  };
  chrome.runtime.onMessage.addListener((message: unknown, _sender, reply) => {
    if (typeof message !== "object" || message === null || !("type" in message) || message.type !== EBAY_DESCRIPTION_FRAME ||
      !("itemId" in message) || message.itemId !== itemId || ebayDescriptionItem(location.href) !== itemId ||
      !("operation" in message) || !isEbayDescriptionOperation(message.operation)) return false;
    const operation = message.operation;
    if (operation.action === "scan") {
      restore();
      let length = 0;
      for (const item of document.querySelectorAll('p, li, #ds_div > div')) {
        if (item.closest('nav, footer, address, form, a, button') || item.querySelector('a, button, input, select, iframe, p, li')) continue;
        const nodes = [...item.childNodes].filter((node): node is Text => node instanceof Text && Boolean(node.data.trim()));
        const node = nodes[0];
        if (!node || nodes.length !== 1 || !visibleProductText(item)) continue;
        const value = node.data.replace(/\s+/g, " ").trim();
        if (value.length < 12 || value.length > 220 || /https?:\/\/|www\.|\S@\S|\b(?:payment|shipping|ships from|dispatched|checkout|returns?|tracking number|phone|contact us|eBay messages)\b|(?:\+?\d[\s().-]*){9,}/i.test(value)) continue;
        if (length + value.length > 600 || lines.length >= 6) break;
        lines.push({ node, original: node.data, value });
        length += value.length + 1;
      }
      if (lines.length) {
        token = crypto.randomUUID();
        reply({ token, lines: lines.map(({ value }) => value) });
      } else reply(null);
    } else if (operation.token === token && operation.action === "restore") {
      restore();
      reply(null);
    } else if (operation.token === token && operation.action === "apply" && lines.length === operation.lines.length) {
      let changed = false;
      const applied = lines.map((line, index) => {
        const replacement = usableTaiwanRewrite(line.value, operation.lines[index], "ebay");
        if (!replacement || !line.node.isConnected || line.node.data !== line.original) return line.value;
        line.replacement = line.original.replace(/\S(?:[\s\S]*\S)?/, () => replacement);
        line.node.data = line.replacement;
        changed = true;
        return replacement;
      });
      reply(changed ? { lines: applied } : null);
    } else reply(null);
    return false;
  });
}
