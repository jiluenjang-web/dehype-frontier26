import { ebayDescriptionItem, EBAY_DESCRIPTION_FRAME, EBAY_DESCRIPTION_LIMIT, EBAY_DESCRIPTION_LINE_LIMIT, EBAY_DESCRIPTION_MAX_LINES, isEbayDescriptionOperation } from "../shared/ebayDescription";
import { visibleProductText } from "../adapters/taiwanProductReader";
import { usableTaiwanRewrite } from "../adapters/taiwanNeutralization";

interface DescriptionNode {
  node: Text;
  original: string;
  replacement?: string;
}

interface DescriptionLine {
  nodes: DescriptionNode[];
  value: string;
}

const textBlocks = 'p, li, dd, td, div';
const excluded = 'nav, footer, address, form, a, button, script, style, [contenteditable], [hidden], [aria-hidden="true"]';
const nonProductCopy = /https?:\/\/|www\.|\S@\S|\b(?:payment|shipping|ships from|dispatched|checkout|returns?|tracking number|phone|contact us|eBay messages)\b|(?:\+?\d[\s().-]*){9,}/i;

function readDescriptionLines(): DescriptionLine[] {
  const lines: DescriptionLine[] = [];
  let length = 0;
  for (const item of document.querySelectorAll(textBlocks)) {
    if (item.closest(excluded) || item.querySelector(`${textBlocks}, a, button, input, select, iframe, h1, h2, h3, h4`)) continue;
    let parts: DescriptionNode[] = [];
    const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node instanceof Element && (node.matches(excluded) || !visibleProductText(node) && !node.matches('br'))) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const flush = () => {
      const value = parts.map(({ original }) => original).join("").replace(/\s+/g, " ").trim();
      const cost = value.length + (lines.length ? 1 : 0);
      if (value.length >= 6 && value.length <= EBAY_DESCRIPTION_LINE_LIMIT && !nonProductCopy.test(value) &&
        lines.length < EBAY_DESCRIPTION_MAX_LINES && length + cost <= EBAY_DESCRIPTION_LIMIT) {
        lines.push({ value, nodes: parts.filter(({ original }) => Boolean(original.trim())) });
        length += cost;
      }
      parts = [];
    };
    if (!visibleProductText(item)) continue;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof HTMLBRElement) flush();
      else if (node instanceof Text) parts.push({ node, original: node.data });
    }
    flush();
    if (lines.length >= EBAY_DESCRIPTION_MAX_LINES || length >= EBAY_DESCRIPTION_LIMIT) break;
  }
  return lines;
}

export function listenForEbayDescription(itemId: string): void {
  let token = "";
  let lines: DescriptionLine[] = [];
  const restore = () => {
    for (const { nodes } of lines) {
      for (const { node, original, replacement } of nodes) if (node.data === replacement) node.data = original;
    }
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
      lines = readDescriptionLines();
      if (lines.length) {
        token = crypto.randomUUID();
        reply({ token, lines: lines.map(({ value }) => value) });
      } else reply(null);
    } else if (operation.token === token && operation.action === "restore") {
      restore();
      reply(null);
    } else if (operation.token === token && operation.action === "apply" && lines.length === operation.lines.length) {
      let changed = false;
      const applied = lines.map(({ value, nodes }, index) => {
        const replacement = usableTaiwanRewrite(value, operation.lines[index], "ebay");
        if (!replacement || nodes.some(({ node, original }) => !node.isConnected || node.data !== original)) return value;
        for (const [position, part] of nodes.entries()) {
          part.replacement = part.original.replace(/\S(?:[\s\S]*\S)?/, () => position === 0 ? replacement : "");
          part.node.data = part.replacement;
        }
        changed = true;
        return replacement;
      });
      reply(changed ? { lines: applied } : null);
    } else reply(null);
    return false;
  });
}
