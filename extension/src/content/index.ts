import { temuLocalePrefix } from "../shared/temuUrl";
import { isSupportedRetailOrigin, readPromotionPage, productPageRetailer, temuProductAdapter as productAdapter } from "../adapters/promotionPageAdapters";
import { findTaiwanNeutralRoot, findTaiwanNeutralizationTargets, readTaiwanProductCopy, usableTaiwanRewrite } from "../adapters/taiwanNeutralization";
import { isUsRetailer, type Retailer } from "../shared/retailers";
import { readEbayItemSpecifics } from "../adapters/usProductAdapter";
import { ebayDescriptionItem, EBAY_DESCRIPTION_REQUEST, isEbayDescriptionLines, isEbayDescriptionOperation, type EbayDescriptionOperation } from "../shared/ebayDescription";
import { listenForEbayDescription } from "./ebayDescriptionFrame";
import { AUDIT_REQUEST, type AuditSnapshot } from "../shared/promotionAudit";
import { AI_SETTINGS_KEY } from "../shared/aiSettings";
import { NEUTRALIZATION_DETAIL_LIMIT, NEUTRALIZATION_UPDATED, neutralizationExcerpt, type NeutralizationChange, type NeutralizationReport } from "../shared/neutralizationChanges";
import { validateNeedMatchResult } from "../shared/needMatch";
import { applyTaiwanNeedMatchModel, evaluateTaiwanNeedMatch, TAIWAN_NEED_MATCH_AI, TAIWAN_NEED_MATCH_GET, TAIWAN_NEED_MATCH_UPDATED, type TaiwanNeedMatchView } from "../shared/taiwanNeedMatch";
import { TemuSearchAdapter } from "../adapters/temuSearchAdapter";
import { readTaiwanSearchProducts } from "../adapters/taiwanSearchAdapter";
import { isTaiwanPriceSearchReadRequest, readTaiwanSearchLocation, summarizeTaiwanPriceSearch, taiwanSearchFallbackKeyword, taiwanSearchKeyword, taiwanSearchProductLink, TAIWAN_PRICE_SEARCH_PLAN, TAIWAN_PRICE_SEARCH_READ, type TaiwanPriceSearchPlan, type TaiwanPriceSearchReadResponse } from "../shared/taiwanPriceSearch";
import {
  applyInlineRebuild,
  type InlineRebuildHandle,
} from "./inlineRebuilder";
import type {
  ContentScriptErrorResponse,
  GetPageStateResponse,
  NeutralizeProductValuesResponse,
  ProductInfo,
  ProductInfoValueOnly,
  RebuildCurrentProductResponse,
  RestoreCurrentProductResponse,
  PriceComparisonErrorResponse,
  PriceComparisonResult,
} from "../shared/productInfo";
import {
  isContentScriptRequest,
  isNeutralizeProductInfoErrorResponse,
  isNeutralizeProductValuesResponse,
  mergeNeutralizedValuesIntoProductInfo,
  toValueOnlyProductInfo,
} from "../shared/productInfo";
import {
  loadUserNeed,
  USER_NEED_STORAGE_KEY,
  type UserNeed,
} from "../shared/userNeed";
import {
  type ComparableProduct,
  parsePrice,
  parseMarketplacePrice,
  selectRandomProducts,
  summarizePrices,
} from "../shared/priceComparison";
import { DecisionReplayRecorder } from "./decisionReplayRecorder";
import { createTaiwanReplayAdapter } from "../adapters/taiwanReplayAdapter";

const searchAdapter = new TemuSearchAdapter();
const SEARCH_STATE_KEY = "dehype-price-search-state";
const EXTRACTION_TIMEOUT_MS = 1_500;
const EXTRACTION_DEBOUNCE_MS = 75;
const NEED_MATCH_TRIGGER_DEBOUNCE_MS = 250;

interface WaitOptions {
  timeoutMs?: number;
  debounceMs?: number;
  getPageUrl?: () => string;
  observerFactory?: (
    callback: MutationCallback,
  ) => Pick<MutationObserver, "observe" | "disconnect">;
}

type ContentResponse =
  | { type: typeof AUDIT_REQUEST; snapshot: AuditSnapshot | null; message?: string }
  | { type: typeof TAIWAN_NEED_MATCH_GET; view: TaiwanNeedMatchView | null }
  | RebuildCurrentProductResponse
  | RestoreCurrentProductResponse
  | GetPageStateResponse
  | ContentScriptErrorResponse
  | PriceComparisonResult
  | TaiwanPriceSearchPlan
  | TaiwanPriceSearchReadResponse
  | PriceComparisonErrorResponse;

let activeRebuild: InlineRebuildHandle | undefined;
let activeResponse: RebuildCurrentProductResponse | undefined;
let ebayDescriptionRestoreToken: string | undefined;
let ebaySpecificsSummary: HTMLElement | undefined;
let ebayCopyChanges: NeutralizationChange[] = [];
let stopNavigationMonitor: (() => void) | undefined;
let activeRebuildUrl: string | undefined;
let pendingNeedMatchTimer: number | undefined;
let lastNeedMatchSignature = "";
let taiwanNeedMatch: { pageUrl: string; signature: string; view: TaiwanNeedMatchView } | undefined;
let taiwanNeedMatchRevision = 0;
let taiwanOriginalCopy: { name: string; description: string | undefined } | undefined;
let lastObservedUrl =
  typeof window !== "undefined" ? window.location.href : "";

export function extractCurrentProduct(
  sourceDocument: Document,
  pageUrl: string = window.location.href,
): ProductInfo | undefined {
  if (!productAdapter.isSupportedPage(pageUrl)) return undefined;
  return productAdapter.extractProductInfo(sourceDocument, pageUrl);
}

export async function waitForCurrentProduct(
  sourceDocument: Document,
  options: WaitOptions = {},
): Promise<ProductInfo | undefined> {
  const getPageUrl = options.getPageUrl ?? (() => window.location.href);
  const timeoutMs = options.timeoutMs ?? EXTRACTION_TIMEOUT_MS;
  const debounceMs = options.debounceMs ?? EXTRACTION_DEBOUNCE_MS;
  const observerFactory =
    options.observerFactory ??
    ((callback: MutationCallback) => new MutationObserver(callback));
  const firstUrl = getPageUrl();
  if (!productAdapter.isSupportedPage(firstUrl)) return undefined;

  let latest = tryExtract(sourceDocument, firstUrl);
  if (latest?.currentPrice) return latest;

  return new Promise((resolve) => {
    let debounceTimer: number | undefined;
    let settled = false;
    const finish = (product: ProductInfo | undefined): void => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timeoutTimer);
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      resolve(product);
    };
    const check = (): void => {
      const url = getPageUrl();
      if (!productAdapter.isSupportedPage(url)) {
        finish(undefined);
        return;
      }
      latest = tryExtract(sourceDocument, url) ?? latest;
      if (latest?.currentPrice) finish(latest);
    };
    const observer = observerFactory(() => {
      if (debounceTimer !== undefined) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(check, debounceMs);
    });
    const timeoutTimer = window.setTimeout(() => finish(latest), timeoutMs);

    observer.observe(sourceDocument.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
}

export async function rebuildCurrentProduct(useAiForTaiwanRetail = false): Promise<ContentResponse> {
  const pageUrl = window.location.href;
  if (activeRebuildUrl !== undefined && activeRebuildUrl !== pageUrl) restoreCurrentProduct();
  if (activeResponse && activeRebuild?.targetsAreConnected()) {
    return { ...activeResponse, neutralizationReport: changeReport(activeRebuild, ebayCopyChanges) };
  }
  if (activeRebuild) restoreCurrentProduct();

  const retailer = productPageRetailer(window.location.href);
  if (retailer) return rebuildTaiwanProduct(retailer, useAiForTaiwanRetail);

  const productInfo = await waitForCurrentProduct(document);
  if (!productInfo) {
    return errorResponse(
      "rebuild",
      "Open a supported Temu product detail page and try again.",
    );
  }
  if (window.location.href !== pageUrl) return errorResponse("rebuild", "The product page changed. Try again on the current page.");

  let pendingRebuild: InlineRebuildHandle | undefined;
  try {
    const neutralized = await requestNeutralizedValues(
      toValueOnlyProductInfo(productInfo),
    );
    if (window.location.href !== pageUrl) return errorResponse("rebuild", "The product page changed. Try again on the current page.");
    if (activeResponse && activeRebuild?.targetsAreConnected()) {
      return { ...activeResponse, neutralizationReport: changeReport(activeRebuild, ebayCopyChanges) };
    }
    const neutralizedProductInfo = mergeNeutralizedValuesIntoProductInfo(
      productInfo,
      neutralized.productValues,
    );
    const neutralLayoutRoot = productAdapter.findNeutralLayoutRoot(document);
    const rebuildOptions = {
      source: neutralized.source,
      findNeutralizationTargets: () =>
        productAdapter.findNeutralizationTargets(document),
      onRestore: restoreCurrentProduct,
      ...(neutralLayoutRoot ? { neutralLayoutRoot } : {}),
      ...(neutralized.fallbackReason
        ? { fallbackReason: neutralized.fallbackReason }
        : {}),
    };
    const rebuild = applyInlineRebuild(
      document,
      neutralizedProductInfo,
      rebuildOptions,
    );
    pendingRebuild = rebuild;

    if (rebuild.appliedFields.length === 0) {
      rebuild.restore();
      return errorResponse(
        "rebuild",
        "Product values were analyzed, but no visible Temu product fields could be rebuilt.",
      );
    }

    const response: RebuildCurrentProductResponse = {
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo: neutralizedProductInfo,
      source: neutralized.source,
      appliedFields: rebuild.appliedFields,
      suppressedElementCount: rebuild.suppressedElementCount,
      deemphasizedElementCount: rebuild.deemphasizedElementCount,
      neutralizationReport: changeReport(rebuild),
    };
    if (neutralized.fallbackReason) {
      response.fallbackReason = neutralized.fallbackReason;
    }
    activeRebuild = rebuild;
    activeResponse = response;
    startNavigationMonitor(window.location.href);
    pendingRebuild = undefined;
    return response;
  } catch (error) {
    pendingRebuild?.restore();
    return errorResponse(
      "rebuild",
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function restoreCurrentProduct(): RestoreCurrentProductResponse {
  activeRebuild?.restore();
  activeRebuild = undefined;
  activeResponse = undefined;
  taiwanOriginalCopy = undefined;
  ebaySpecificsSummary?.remove();
  ebaySpecificsSummary = undefined;
  ebayCopyChanges = [];
  void restoreEbayDescription();
  activeRebuildUrl = undefined;
  stopNavigationMonitor?.();
  stopNavigationMonitor = undefined;
  return { type: "DEHYPE_RESTORE_CURRENT_PRODUCT_RESULT" };
}

function changeReport(rebuild: InlineRebuildHandle, frameChanges: NeutralizationChange[] = []): NeutralizationReport {
  const changes = [...rebuild.getChanges(), ...frameChanges];
  return { changes: changes.slice(0, NEUTRALIZATION_DETAIL_LIMIT), total: changes.length };
}

function notifyNeutralizationUpdated(): void {
  void chrome.runtime.sendMessage({ type: NEUTRALIZATION_UPDATED }).catch(() => {});
}

function restoreFromPage(): void {
  restoreCurrentProduct();
  notifyNeutralizationUpdated();
}

function restoreEbayDescription(): Promise<unknown> | undefined {
  const token = ebayDescriptionRestoreToken;
  ebayDescriptionRestoreToken = undefined;
  return token ? requestEbayDescription({ action: "restore", token }) : undefined;
}

async function rebuildTaiwanProduct(retailer: Retailer, useAi: boolean): Promise<ContentResponse> {
  const pageUrl = window.location.href;
  const surface = findTaiwanNeutralRoot(document, retailer);
  if (!surface) return errorResponse("rebuild", "商品頁尚未載入，請重新整理後再試。");
  let rebuild: InlineRebuildHandle | undefined;
  let frameRestoreToken: string | undefined;
  const frameChanges: NeutralizationChange[] = [];
  let summary: HTMLElement | undefined;
  try {
    const snapshot = readPromotionPage(document, pageUrl);
    const visibleCopy = useAi || retailer === "ebay" ? readTaiwanProductCopy(surface, retailer) : [];
    const copy = useAi ? visibleCopy : [];
    const hasDescription = visibleCopy.some(({ field }) => field === "description");
    const frame = useAi && retailer === "ebay" && !hasDescription
      ? await readEbayDescriptionCopy(surface, pageUrl) : undefined;
    let modelValues: ProductInfoValueOnly = {};
    let fallbackReason: string | undefined;
    if (copy.length > 0 || frame) {
      try {
        const values = Object.fromEntries(copy.map(({ field, value }) => [field, value]));
        if (frame) values.description = frame.lines.join("\n");
        const neutralized = await requestNeutralizedValues(values);
        if (neutralized.source === "model") modelValues = neutralized.productValues;
      } catch {
        // The local pass is still available if the provider request fails.
      }
      if (window.location.href !== pageUrl || !surface.isConnected) {
        return errorResponse("rebuild", "商品頁已變更，請在目前的商品頁重新操作。");
      }
      if (activeResponse && activeRebuild?.targetsAreConnected()) {
        return { ...activeResponse, neutralizationReport: changeReport(activeRebuild, ebayCopyChanges) };
      }
    }
    const copyRewrites = copy.flatMap(({ field, parts }) => {
      const lines = modelValues[field]?.trim().split(/\r?\n/);
      if (lines?.length !== parts.length || parts.some(({ node, original }) => !surface.contains(node) || node.data !== original)) return [];
      return parts.flatMap((part, index) => {
        const value = usableTaiwanRewrite(part.value, lines[index], retailer);
        return value ? [{ ...part, field, value }] : [];
      });
    });
    let frameDescription: string | undefined;
    const frameLines = frame && modelValues.description?.trim().split(/\r?\n/);
    if (frame && isEbayDescriptionLines(frameLines) && frame.lines.length === frameLines.length) {
      const result = await requestEbayDescription({ action: "apply", token: frame.token, lines: frameLines });
      if (isRecord(result) && isEbayDescriptionLines(result.lines)) {
        frameRestoreToken = frame.token;
        frameDescription = result.lines.join("\n");
        if (result.lines.length === frame.lines.length) {
          for (const [index, after] of result.lines.entries()) {
            const before = frame.lines[index];
            if (before !== undefined && before !== after) {
              frameChanges.push({ action: "rewritten", reason: "product-copy", before: neutralizationExcerpt(before), after: neutralizationExcerpt(after) });
            }
          }
        }
      }
      if (window.location.href !== pageUrl || !surface.isConnected) {
        throw new Error("商品頁已變更，請在目前的商品頁重新操作。");
      }
    }
    const source = copyRewrites.length > 0 || frameDescription ? "model" : "structural";
    if (useAi && source === "structural") fallbackReason = "AI did not supply applicable changes to this product’s text.";
    rebuild = applyInlineRebuild(document, undefined, {
      source,
      copyRewrites,
      findNeutralizationTargets: () => findTaiwanNeutralizationTargets(surface, retailer),
      preservedProductSurface: surface,
      onRestore: restoreCurrentProduct,
    });
    const specifics = retailer === "ebay" && !hasDescription && !frame ? readEbayItemSpecifics(surface) : undefined;
    if (specifics) summary = addEbaySpecificsSummary(surface, specifics);
    const description = frameDescription ?? (summary ? specifics : undefined);
    const appliedFields = description ? [...rebuild.appliedFields, "description" as const] : rebuild.appliedFields;
    if (rebuild.suppressedElementCount === 0 && rebuild.rewrittenElementCount === 0 && rebuild.deemphasizedElementCount === 0 && appliedFields.length === 0) {
      rebuild.restore();
      return errorResponse("rebuild", useAi ? "沒有可套用的 AI 文案改寫，也沒有辨識到可安全隱藏的促購區塊。" : "這個商品頁沒有辨識到可安全隱藏的促購區塊。");
    }
    const productInfo: ProductInfo = { name: { id: "dehype-preserved-product-name", value: snapshot.product } };
    if (description) productInfo.description = { id: "dehype-product-description", value: description };
    for (const { field, parts } of copy) {
      if (rebuild.appliedFields.includes(field)) {
        productInfo[field] = { id: `dehype-product-${field}`, value: parts.map(({ node }) => node.data.trim()).join("\n") };
      }
    }
    const response: RebuildCurrentProductResponse = {
      type: "DEHYPE_REBUILD_CURRENT_PRODUCT_RESULT",
      productInfo,
      source,
      appliedFields,
      suppressedElementCount: rebuild.suppressedElementCount,
      deemphasizedElementCount: rebuild.deemphasizedElementCount,
      neutralizationReport: changeReport(rebuild, frameChanges),
      ...(rebuild.rewrittenElementCount > 0 && { rewrittenElementCount: rebuild.rewrittenElementCount }),
      ...(fallbackReason && { fallbackReason }),
    };
    activeRebuild = rebuild;
    activeResponse = response;
    ebayDescriptionRestoreToken = frameRestoreToken;
    ebaySpecificsSummary = summary;
    ebayCopyChanges = frameChanges;
    if (rebuild.appliedFields.length > 0) {
      taiwanOriginalCopy = { name: snapshot.product, description: copy.find(({ field }) => field === "description")?.value };
    }
    startNavigationMonitor(pageUrl, surface);
    return response;
  } catch (error) {
    rebuild?.restore();
    summary?.remove();
    if (frameRestoreToken) void requestEbayDescription({ action: "restore", token: frameRestoreToken });
    return errorResponse("rebuild", error instanceof Error ? error.message : String(error));
  }
}

function addEbaySpecificsSummary(surface: HTMLElement, specifics: string): HTMLElement | undefined {
  const title = surface.querySelector('.x-item-title, h1.x-item-title__mainTitle');
  if (!title) return undefined;
  const summary = document.createElement("section");
  summary.setAttribute("data-dehype-listing-summary", "");
  const heading = document.createElement("h2");
  heading.textContent = "Product details from item specifics";
  const list = document.createElement("ul");
  for (const fact of specifics.split("\n")) {
    const item = document.createElement("li");
    item.textContent = fact;
    list.append(item);
  }
  summary.append(heading, list);
  title.after(summary);
  return summary;
}

async function readEbayDescriptionCopy(surface: HTMLElement, pageUrl: string): Promise<{ token: string; lines: string[] } | undefined> {
  const frame = surface.querySelector<HTMLIFrameElement>('iframe#desc_ifr');
  const itemId = frame && ebayDescriptionItem(frame.src);
  if (!itemId || itemId !== taiwanSearchProductLink("ebay", pageUrl)?.productId) return undefined;
  let result = await requestEbayDescription({ action: "scan" });
  // The description frame can be present before its content script starts.
  for (let attempt = 0; attempt < 3 && (result === undefined || (isRecord(result) && result.unavailable === true)); attempt += 1) {
    await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
    if (window.location.href !== pageUrl || !frame.isConnected) return undefined;
    result = await requestEbayDescription({ action: "scan" });
  }
  if (isRecord(result) && typeof result.token === "string" && isEbayDescriptionOperation({ action: "restore", token: result.token }) &&
    isEbayDescriptionLines(result.lines)) return { token: result.token, lines: result.lines };
  return undefined;
}

async function requestEbayDescription(operation: EbayDescriptionOperation): Promise<unknown> {
  return chrome.runtime.sendMessage({ type: EBAY_DESCRIPTION_REQUEST, operation }).catch(() => undefined);
}

export async function analyzeCurrentProductNeedMatch(
  options: WaitOptions = {},
): Promise<boolean> {
  const pageUrl = window.location.href;
  const retailer = productPageRetailer(pageUrl);
  if (retailer) return analyzeTaiwanProductNeedMatch(pageUrl, retailer);
  const userNeed = await loadCurrentUserNeed();
  if (!userNeed) return false;

  const productInfo = await waitForCurrentProduct(document, options);
  if (!productInfo) return false;

  const productValues = toValueOnlyProductInfo(productInfo);
  const signature = needMatchSignature(
    window.location.href,
    productValues,
    userNeed,
  );
  if (signature === lastNeedMatchSignature) return false;

  lastNeedMatchSignature = signature;
  await chrome.runtime.sendMessage({
    type: "DEHYPE_ANALYZE_NEED_MATCH_VALUES",
    productValues,
  });
  return true;
}

async function analyzeTaiwanProductNeedMatch(pageUrl: string, retailer: Retailer): Promise<boolean> {
  const revision = taiwanNeedMatchRevision;
  const need = await loadCurrentUserNeed();
  if (revision !== taiwanNeedMatchRevision || pageUrl !== window.location.href) return false;
  const surface = findTaiwanNeutralRoot(document, retailer);
  let snapshot: AuditSnapshot | undefined;
  if (surface && need) {
    try { snapshot = readPromotionPage(document, pageUrl, false); } catch { /* The product may still be loading. */ }
  }
  if (!surface || !snapshot || !need) {
    if (taiwanNeedMatch) {
      taiwanNeedMatch = undefined;
      notifyTaiwanNeedMatchUpdated();
    }
    return false;
  }
  const name = (taiwanOriginalCopy?.name ?? snapshot.product).slice(0, 300);
  const copy = taiwanOriginalCopy?.description ?? readTaiwanProductCopy(surface, retailer).find(({ field }) => field === "description")?.value;
  const description = retailer === "ebay" ? [copy, readEbayItemSpecifics(surface)].filter(Boolean).join("\n").slice(0, 600) : copy;
  const variant = snapshot.variant?.slice(0, 160);
  const facts = { name, price: snapshot.preview?.price ?? snapshot.currentPrice, variant, description, marketplace: isUsRetailer(retailer) };
  const signature = JSON.stringify({ pageUrl, facts, need });
  if (taiwanNeedMatch?.signature === signature) return false;
  const result = evaluateTaiwanNeedMatch(facts, need);
  const exchange = isUsRetailer(retailer) && facts.price
    ? { price: facts.price, pageUrl, ...(variant && { variant }) } : undefined;
  const view: TaiwanNeedMatchView = { result, source: "local", ...(exchange && { exchange }) };
  const entry = { pageUrl, signature, view };
  taiwanNeedMatch = entry;
  notifyTaiwanNeedMatchUpdated();
  if (need.mustHave.length + need.niceToHave.length + need.exclude.length > 0) {
    try {
      const response: unknown = await chrome.runtime.sendMessage({
        type: TAIWAN_NEED_MATCH_AI, name,
        description: [variant && `目前選擇的規格：${variant}`, description].filter(Boolean).join("\n"),
      });
      if (!response || taiwanNeedMatch !== entry || revision !== taiwanNeedMatchRevision || pageUrl !== window.location.href) return true;
      const model = validateNeedMatchResult(response);
      entry.view = { ...view, source: "model", result: applyTaiwanNeedMatchModel(result, model) };
      notifyTaiwanNeedMatchUpdated();
    } catch {
      // The on-device result is already available if the provider fails.
    }
  }
  return true;
}

function notifyTaiwanNeedMatchUpdated(): void {
  void chrome.runtime.sendMessage({ type: TAIWAN_NEED_MATCH_UPDATED }).catch(() => {
    // The side panel may be closed.
  });
}

export function handleContentMessage(
  message: unknown,
  sendResponse: (response: ContentResponse) => void,
): boolean {
  if (activeRebuildUrl !== undefined && activeRebuildUrl !== window.location.href) restoreCurrentProduct();
  if (isTaiwanPriceSearchReadRequest(message)) {
    const location = readTaiwanSearchLocation(window.location.href);
    if (location?.retailer !== message.retailer || location.keyword !== message.keyword) return false;
    sendResponse({ type: TAIWAN_PRICE_SEARCH_READ, products: readTaiwanSearchProducts(document, location.retailer) });
    return false;
  }
  if (typeof message === "object" && message !== null && "type" in message && message.type === TAIWAN_NEED_MATCH_GET) {
    sendResponse({ type: TAIWAN_NEED_MATCH_GET, view: taiwanNeedMatch?.pageUrl === window.location.href ? taiwanNeedMatch.view : null });
    return false;
  }
  if (typeof message === "object" && message !== null && "type" in message && message.type === AUDIT_REQUEST) {
    try {
      if (activeRebuild?.targetsAreConnected()) throw new Error("Restore the original page before checking promotion wording.");
      sendResponse({ type: AUDIT_REQUEST, snapshot: readPromotionPage(document, window.location.href) });
    } catch (error) {
      sendResponse({ type: AUDIT_REQUEST, snapshot: null, message: error instanceof Error ? error.message : "Unable to read page offers." });
    }
    return false;
  }
  if (!isContentScriptRequest(message)) return false;

  if (message.type === "DEHYPE_GET_PAGE_STATE") {
    const retailer = productPageRetailer(window.location.href);
    const localNeutralization = Boolean(retailer);
    const rebuild = activeResponse && activeRebuild?.targetsAreConnected() ? activeRebuild : undefined;
    sendResponse({
      type: "DEHYPE_PAGE_STATE_RESULT",
      neutralized: Boolean(rebuild),
      ...(rebuild && { neutralizationReport: changeReport(rebuild, ebayCopyChanges) }),
      priceComparisonActive: !isSupportedRetailOrigin(window.location.href) && sessionStorage.getItem(SEARCH_STATE_KEY) !== null,
      supportedProduct: localNeutralization || productAdapter.isSupportedPage(window.location.href),
      priceComparisonSupported: localNeutralization || Boolean(readTaiwanSearchLocation(window.location.href)) || productAdapter.isSupportedPage(window.location.href),
      ...(localNeutralization && { localNeutralization }),
      ...(retailer && { retailer }),
    });
    return false;
  }
  if (message.type === "DEHYPE_RESTORE_CURRENT_PRODUCT") {
    const frameRestore = restoreEbayDescription();
    const restored = restoreCurrentProduct();
    if (frameRestore) {
      void frameRestore.then(() => sendResponse(restored));
      return true;
    }
    sendResponse(restored);
    return false;
  }

  if (message.type === "DEHYPE_REBUILD_CURRENT_PRODUCT") {
    void rebuildCurrentProduct(message.useAiForTaiwanRetail).then(sendResponse);
    return true;
  }
  if (isSupportedRetailOrigin(window.location.href)) {
    if (message.type === "DEHYPE_PRICE_COMPARISON") sendResponse(compareTaiwanPage(window.location.href));
    else sendResponse({ type: "DEHYPE_PRICE_COMPARISON_ERROR", message: "Original product page was kept open." });
    return false;
  }
  if (message.type === "DEHYPE_RETURN_FROM_SEARCH") {
    returnFromSearch();
    sendResponse({ type: "DEHYPE_PRICE_COMPARISON_ERROR", message: "Returning to the original product page." });
    return false;
  }

  if (message.type === "DEHYPE_PRICE_COMPARISON") {
    void compareCurrentProduct().then(sendResponse);
    return true;
  }

  return false;
}

function compareTaiwanPage(pageUrl: string): PriceComparisonResult | PriceComparisonErrorResponse | TaiwanPriceSearchPlan {
  try {
    const search = readTaiwanSearchLocation(pageUrl);
    if (search) {
      const products = readTaiwanSearchProducts(document, search.retailer);
      const result = summarizeTaiwanPriceSearch(search.retailer, search.keyword, search.keyword, products);
      if (!result) throw new Error("這個搜尋頁目前沒有可比對的單一標價。商品載入後可再試一次。");
      return result;
    }
    const retailer = productPageRetailer(pageUrl);
    const link = retailer && taiwanSearchProductLink(retailer, pageUrl);
    if (!retailer || !link) throw new Error("請先開啟支援的商品頁。");
    const snapshot = readPromotionPage(document, pageUrl, false);
    const productName = taiwanOriginalCopy?.name ?? snapshot.product;
    const searchKeyword = taiwanSearchKeyword(productName);
    if (!/[\p{L}\p{N}]/u.test(searchKeyword)) throw new Error("這個商品的名稱無法產生搜尋關鍵字。");
    const fallbackKeyword = taiwanSearchFallbackKeyword(productName, searchKeyword);
    const currency = snapshot.currentPrice ? parseMarketplacePrice(snapshot.currentPrice)?.currency : undefined;
    return { type: TAIWAN_PRICE_SEARCH_PLAN, retailer, productId: link.productId, productName, searchKeyword,
      ...(currency && { currency }),
      ...(fallbackKeyword && { fallbackKeyword }) };
  } catch (error) {
    return { type: "DEHYPE_PRICE_COMPARISON_ERROR", message: error instanceof Error ? error.message : String(error) };
  }
}

export async function searchTemu(keyword: string): Promise<unknown> {
  const pageUrl = new URL(window.location.href);
  const localePrefix = temuLocalePrefix(pageUrl.pathname);
  const pageSn = pageUrl.pathname.includes("search_result") ? 10009 : 10032;
  const response = await fetch(
    `${pageUrl.origin}${localePrefix}/api/poppy/v2/search_activation?scene=search_activation`,
    {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        scene: "search_activation",
        listId: crypto.randomUUID().replaceAll("-", ""),
        pageSn,
        moduleCustomReqMap: { "200256": { pageSize: 50, offset: 0 } },
        historical_words: [],
        query: keyword,
      }),
    },
  );
  const responseBody: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const apiError = isRecord(responseBody) && isRecord(responseBody.result)
      ? responseBody.result
      : responseBody;
    const errorCode = isRecord(responseBody) &&
      typeof responseBody.error_code === "number"
      ? `, error_code ${responseBody.error_code}`
      : "";
    const message = isRecord(apiError) && typeof apiError.message === "string"
      ? apiError.message
      : response.status === 429
        ? "Temu temporarily rate-limited this browser session. Try again later."
        : "Temu rejected the request.";
    throw new Error(`Temu Search API failed (${response.status}${errorCode}): ${message}`);
  }
  return responseBody;
}

async function compareCurrentProduct(): Promise<ContentResponse> {
  if (searchAdapter.isSearchPage(window.location.href)) return readDomSearchComparison();
  try {
    const productInfo = await waitForCurrentProduct(document);
    if (!productInfo) throw new Error("No supported Temu product was found on this page.");
    const keywordResponse: unknown = await chrome.runtime.sendMessage({
      type: "DEHYPE_GENERATE_SEARCH_KEYWORD",
      productName: productInfo.name.value,
    });
    if (!isKeywordResponse(keywordResponse)) {
      throw new Error(isErrorResponse(keywordResponse) ? keywordResponse.message : "The keyword service returned an invalid response.");
    }
    const rawResponse = await searchTemu(keywordResponse.searchKeyword);
    const products = extractComparableProducts(rawResponse);
    const selectedProducts = selectRandomProducts(products);
    const summary = summarizePrices(selectedProducts.map(({ price }) => price));
    if (!summary) throw new Error("Temu returned no products with valid prices.");
    return {
      type: "DEHYPE_PRICE_COMPARISON_RESULT",
      source: "api",
      productName: productInfo.name.value,
      searchKeyword: keywordResponse.searchKeyword,
      products: selectedProducts,
      ...summary,
    };
  } catch (error) {
    if (isRateLimitError(error)) {
      const productInfo = await waitForCurrentProduct(document);
      if (productInfo) {
        beginDomSearch(productInfo, await getSearchKeyword(productInfo.name.value));
        return {
          type: "DEHYPE_PRICE_COMPARISON_ERROR",
          message: "Temu API is rate-limited. Opening the Temu search page to compare rendered results.",
        };
      }
    }
    return {
      type: "DEHYPE_PRICE_COMPARISON_ERROR",
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

async function getSearchKeyword(productName: string): Promise<string> {
  const response: unknown = await chrome.runtime.sendMessage({
    type: "DEHYPE_GENERATE_SEARCH_KEYWORD",
    productName,
  });
  if (isKeywordResponse(response)) return response.searchKeyword;
  throw new Error(isErrorResponse(response) ? response.message : "The keyword service returned an invalid response.");
}

function beginDomSearch(productInfo: ProductInfo, keyword: string): void {
  sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({
    originalUrl: window.location.href,
    productName: productInfo.name.value,
    keyword,
  }));
  window.location.assign(searchAdapter.buildSearchUrl(keyword, window.location.href));
}

async function resumeDomSearch(): Promise<void> {
  if (!searchAdapter.isSearchPage(window.location.href) || !sessionStorage.getItem(SEARCH_STATE_KEY)) return;
  await chrome.runtime.sendMessage(await readDomSearchComparison()).catch(() => undefined);
}

async function readDomSearchComparison(): Promise<PriceComparisonResult | PriceComparisonErrorResponse> {
  let state: { originalUrl?: string; productName?: string; keyword?: string } = {};
  try {
    state = JSON.parse(sessionStorage.getItem(SEARCH_STATE_KEY) ?? "{}") as typeof state;
  } catch {
    sessionStorage.removeItem(SEARCH_STATE_KEY);
  }
  const keyword = state.keyword ?? new URL(window.location.href).searchParams.get("search_key") ?? "Temu";
  const products = await waitForSearchProducts();
  const currentProductId = /-g-(\d+)\.html/i.exec(state.originalUrl ?? "")?.[1];
  const selectedProducts = selectRandomProducts(products.filter(({ productId }) => !currentProductId || productId !== currentProductId));
  const summary = summarizePrices(selectedProducts.map(({ price }) => price));
  if (!summary) return {
    type: "DEHYPE_PRICE_COMPARISON_ERROR",
    message: "Temu search page loaded, but no other products with readable prices were found.",
  };
  return {
    type: "DEHYPE_PRICE_COMPARISON_RESULT", source: "dom",
    productName: state.productName ?? keyword, searchKeyword: keyword, products: selectedProducts, ...summary,
  };
}

function waitForSearchProducts(): Promise<ComparableProduct[]> {
  const first = searchAdapter.extractProducts(document);
  if (first.length > 0) return Promise.resolve(first);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => finish(searchAdapter.extractProducts(document)), 10_000);
    const observer = new MutationObserver(() => {
      const products = searchAdapter.extractProducts(document);
      if (products.length > 0) finish(products);
    });
    const finish = (products: ComparableProduct[]): void => {
      observer.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
      resolve(products);
    };
    observer.observe(document.documentElement, { childList: true, subtree: true });
  });
}

function returnFromSearch(): void {
  const rawState = sessionStorage.getItem(SEARCH_STATE_KEY);
  sessionStorage.removeItem(SEARCH_STATE_KEY);
  if (!rawState) return;
  try {
    const state = JSON.parse(rawState) as { originalUrl?: string };
    if (typeof state.originalUrl === "string" && productAdapter.isSupportedPage(state.originalUrl)) {
      window.location.assign(state.originalUrl);
    }
  } catch {
    // Ignore malformed transient search state.
  }
}

function isRateLimitError(error: unknown): boolean {
  return error instanceof Error && /429|40002|rate-limited/i.test(error.message);
}

function extractComparableProducts(response: unknown) {
  const goodsList = isRecord(response) && isRecord(response.result) &&
    isRecord(response.result.data) && Array.isArray(response.result.data.goods_list)
    ? response.result.data.goods_list
    : [];
  return goodsList.flatMap((goods): ComparableProduct[] => {
    const product = parseComparableProduct(goods);
    return product ? [product] : [];
  });
}

function parseComparableProduct(goods: unknown): ComparableProduct | undefined {
  if (!isRecord(goods) || !isRecord(goods.price_info)) return undefined;
  const parsedPrice = parsePrice(goods.price_info.price_str);
  const name = typeof goods.goods_name === "string" ? goods.goods_name.trim() : "";
  if (!parsedPrice || !name) return undefined;
  return {
    ...parsedPrice,
    name,
    ...(typeof goods.goods_id === "string" ? { productId: goods.goods_id } : {}),
    ...(typeof goods.goods_url === "string" ? { productUrl: goods.goods_url } : {}),
  };
}

function isKeywordResponse(value: unknown): value is { searchKeyword: string } {
  return isRecord(value) && value.type === "DEHYPE_GENERATE_SEARCH_KEYWORD_RESULT" &&
    typeof value.searchKeyword === "string" && value.searchKeyword.length > 0;
}

function isErrorResponse(value: unknown): value is { message: string } {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_ERROR" &&
    typeof value.message === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tryExtract(sourceDocument: Document, pageUrl: string): ProductInfo | undefined {
  try {
    return extractCurrentProduct(sourceDocument, pageUrl);
  } catch {
    return undefined;
  }
}

async function requestNeutralizedValues(
  productValues: ProductInfoValueOnly,
): Promise<NeutralizeProductValuesResponse> {
  const response: unknown = await chrome.runtime.sendMessage({
    type: "DEHYPE_NEUTRALIZE_VALUES",
    productValues,
  });

  if (isNeutralizeProductValuesResponse(response)) return response;
  if (isNeutralizeProductInfoErrorResponse(response)) {
    throw new Error(response.message);
  }
  throw new Error("The analysis service returned an invalid response.");
}

function startNavigationMonitor(pageUrl: string, surface?: HTMLElement): void {
  stopNavigationMonitor?.();
  activeRebuildUrl = pageUrl;
  let previousReport = activeResponse?.neutralizationReport;
  const scan = (): void => {
    if (!activeRebuild) return;
    activeRebuild.neutralizeNewElements();
    const report = changeReport(activeRebuild, ebayCopyChanges);
    if (JSON.stringify(report) === JSON.stringify(previousReport)) return;
    previousReport = report;
    notifyNeutralizationUpdated();
  };
  const checkUrl = (): void => {
    if (
      window.location.href !== pageUrl ||
      !activeRebuild?.targetsAreConnected()
    ) {
      restoreFromPage();
      return;
    }
    if (!surface) scan();
  };
  const observer = new MutationObserver(checkUrl);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  let pendingScan: number | undefined;
  const surfaceObserver = surface ? new MutationObserver(() => {
    if (pendingScan !== undefined) return;
    pendingScan = window.setTimeout(() => {
      pendingScan = undefined;
      checkUrl();
      scan();
    }, 50);
  }) : undefined;
  if (surface && surfaceObserver) {
    surfaceObserver.observe(surface, {
      childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["class", "hidden", "aria-hidden", "aria-label", "data-testid", "data-regression"],
    });
  }
  window.addEventListener("popstate", checkUrl);
  window.addEventListener("hashchange", checkUrl);
  stopNavigationMonitor = () => {
    observer.disconnect();
    surfaceObserver?.disconnect();
    if (pendingScan !== undefined) window.clearTimeout(pendingScan);
    window.removeEventListener("popstate", checkUrl);
    window.removeEventListener("hashchange", checkUrl);
  };
}

function startNeedMatchAutomation(): void {
  if (!chrome.storage?.local || !chrome.storage.onChanged) return;

  window.__dehypeStopNeedMatchAutomation?.();
  const taiwan = isSupportedRetailOrigin(window.location.href);

  const storageListener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== "local") return;
    if (taiwan && (AI_SETTINGS_KEY in changes || USER_NEED_STORAGE_KEY in changes)) {
      taiwanNeedMatchRevision += 1;
      taiwanNeedMatch = undefined;
      notifyTaiwanNeedMatchUpdated();
      scheduleNeedMatchAnalysis();
      return;
    }
    if (!(USER_NEED_STORAGE_KEY in changes)) return;

    if (changes[USER_NEED_STORAGE_KEY]?.newValue === undefined) {
      lastNeedMatchSignature = "";
      return;
    }

    scheduleNeedMatchAnalysis();
  };
  chrome.storage.onChanged.addListener(storageListener);

  patchHistoryNavigation();
  window.addEventListener("popstate", handlePossibleProductNavigation);
  window.addEventListener("hashchange", handlePossibleProductNavigation);
  const trackRetailChange = (): void => {
    if (pendingNeedMatchTimer === undefined && productPageRetailer(window.location.href)) scheduleNeedMatchAnalysis();
  };
  const observer = new MutationObserver((records) => {
    handlePossibleProductNavigation();
    if (!taiwan || pendingNeedMatchTimer !== undefined) return;
    const retailer = productPageRetailer(window.location.href);
    const surface = retailer && findTaiwanNeutralRoot(document, retailer);
    if (!taiwanNeedMatch || !surface || records.some(({ target, addedNodes }) =>
      surface.contains(target) || Array.from(addedNodes).some((node) => node.contains(surface)))) trackRetailChange();
  });
  observer.observe(document.documentElement, {
    childList: true, subtree: true,
    ...(taiwan && { characterData: true, attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "aria-selected", "class", "hidden"] }),
  });
  if (taiwan) document.addEventListener("change", trackRetailChange);
  window.__dehypeStopNeedMatchAutomation = () => {
    if (pendingNeedMatchTimer !== undefined) {
      window.clearTimeout(pendingNeedMatchTimer);
      pendingNeedMatchTimer = undefined;
    }
    observer.disconnect();
    if (taiwan) document.removeEventListener("change", trackRetailChange);
    window.removeEventListener("popstate", handlePossibleProductNavigation);
    window.removeEventListener("hashchange", handlePossibleProductNavigation);
    if (typeof chrome !== "undefined") {
      chrome.storage?.onChanged?.removeListener?.(storageListener);
    }
  };

  if (window.__dehypeSkipInitialNeedMatch && !taiwan) {
    window.__dehypeSkipInitialNeedMatch = false;
  } else {
    scheduleNeedMatchAnalysis();
  }
}

function scheduleNeedMatchAnalysis(): void {
  if (pendingNeedMatchTimer !== undefined) {
    window.clearTimeout(pendingNeedMatchTimer);
  }

  pendingNeedMatchTimer = window.setTimeout(() => {
    pendingNeedMatchTimer = undefined;
    void analyzeCurrentProductNeedMatch().catch(() => {
      // Background stores user-visible Need Match failures when analysis starts.
    });
  }, NEED_MATCH_TRIGGER_DEBOUNCE_MS);
}

function handlePossibleProductNavigation(): void {
  if (typeof window === "undefined") return;
  if (window.location.href === lastObservedUrl) return;
  lastObservedUrl = window.location.href;
  restoreCurrentProduct();
  if (taiwanNeedMatch) {
    taiwanNeedMatch = undefined;
    notifyTaiwanNeedMatchUpdated();
  }
  scheduleNeedMatchAnalysis();
}

function patchHistoryNavigation(): void {
  if (window.__dehypeNeedMatchHistoryPatched) return;
  window.__dehypeNeedMatchHistoryPatched = true;

  const originalPushState = history.pushState;
  history.pushState = function pushState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    originalPushState.apply(this, [data, unused, url]);
    handlePossibleProductNavigation();
  };

  const originalReplaceState = history.replaceState;
  history.replaceState = function replaceState(
    this: History,
    data: unknown,
    unused: string,
    url?: string | URL | null,
  ): void {
    originalReplaceState.apply(this, [data, unused, url]);
    handlePossibleProductNavigation();
  };
}

async function loadCurrentUserNeed(): Promise<UserNeed | null> {
  try {
    return await loadUserNeed(chrome.storage.local);
  } catch {
    return null;
  }
}

function needMatchSignature(
  pageUrl: string,
  productValues: ProductInfoValueOnly,
  userNeed: UserNeed,
): string {
  return JSON.stringify({ pageUrl, productValues, userNeed });
}

function errorResponse(
  operation: "rebuild" | "restore",
  message: string,
): ContentScriptErrorResponse {
  return { type: "DEHYPE_CONTENT_SCRIPT_ERROR", operation, message };
}

const ebayFrameId = window.top !== window ? ebayDescriptionItem(window.location.href) : undefined;
if (ebayFrameId && typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
  listenForEbayDescription(ebayFrameId);
} else if (
  typeof chrome !== "undefined" &&
  chrome.runtime?.onMessage &&
  !window.__dehypeContentScriptInitialized
) {
  window.__dehypeContentScriptInitialized = true;
  const url = window.location.href;
  const taiwan = isSupportedRetailOrigin(url);
  const retailer = productPageRetailer(url) ?? readTaiwanSearchLocation(url)?.retailer;
  const recorder = retailer
    ? new DecisionReplayRecorder({ document, adapter: createTaiwanReplayAdapter(retailer) })
    : !taiwan ? new DecisionReplayRecorder({ document, adapter: productAdapter }) : undefined;
  chrome.runtime.onMessage.addListener(
    (message: unknown, _sender, sendResponse): boolean => {
      if (
        recorder && typeof message === "object" &&
        message !== null &&
        "type" in message &&
        message.type === "DEHYPE_REPLAY_STOP_VIEW"
      ) {
        const leftAt =
          "leftAt" in message && typeof message.leftAt === "number"
            ? message.leftAt
            : undefined;
        const eventId = "eventId" in message && typeof message.eventId === "string" ? message.eventId : undefined;
        recorder.stopActiveView(leftAt, eventId);
        sendResponse({ type: "DEHYPE_REPLAY_STOP_VIEW_RESULT" });
        return false;
      }
      return handleContentMessage(message, sendResponse);
    },
  );
  if (recorder) {
    window.__dehypeStopDecisionReplayRecorder?.();
    recorder.start();
    window.__dehypeStopDecisionReplayRecorder = () =>
      recorder.stop();
  }
  if (!taiwan) void resumeDomSearch();
  if (!taiwan || retailer) startNeedMatchAutomation();
}

declare global {
  interface Window {
    __dehypeContentScriptInitialized?: boolean;
    __dehypeNeedMatchHistoryPatched?: boolean;
    __dehypeSkipInitialNeedMatch?: boolean;
    __dehypeStopNeedMatchAutomation?: () => void;
    __dehypeStopDecisionReplayRecorder?: () => void;
  }
}
