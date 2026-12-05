import { isSupportedTemuProductUrl } from "../shared/temuUrl.js";
import {
  AI_REMOTE_CONSENT_VERSION,
  AI_SETTINGS_VERSION,
  defaultModelForProvider,
  loadAiSettings,
  requestProviderPermission,
  revokeUnusedProviderPermissions,
  saveAiSettings,
  type AiSettings,
} from "../shared/aiSettings.js";
import {
  assessBudget,
  clearNeedMatchAnalysis,
  loadNeedMatchAnalysis,
  NEED_MATCH_STORAGE_KEY,
  validateNeedMatchAnalysisState,
  validateNeedMatchResult,
  type NeedMatchAnalysisState,
  type NeedMatchItem,
  type NeedMatchResult,
  type NeedMatchStatus,
} from "../shared/needMatch.js";
import { summarizeTaiwanNeedMatch, TAIWAN_NEED_MATCH_GET, TAIWAN_NEED_MATCH_UPDATED, type TaiwanNeedMatchView } from "../shared/taiwanNeedMatch.js";
import { isTaiwanPriceSearchPlan, readTaiwanSearchLocation, taiwanSearchProductLink, taiwanSearchUrl } from "../shared/taiwanPriceSearch.js";
import { isRetailer, retailers } from "../shared/retailers.js";
import { compareTaiwanPrices } from "./taiwanPriceComparison.js";
import {
  createPriceBins,
  isBinInBudget,
  parseMarketplacePrice,
  type ParsedPrice,
  type PriceBin,
} from "../shared/priceComparison.js";
import { convertExchangePrice, fetchExchangeRate, isExchangeCurrency, type ExchangeCurrency } from "../shared/exchangeRates.js";
import type {
  GetPageStateResponse,
  PriceComparisonResult,
  RebuildCurrentProductResponse,
} from "../shared/productInfo.js";
import { sendMessageToActiveTab } from "../shared/tabActions.js";
import { isNeutralizationReport, NEUTRALIZATION_UPDATED, neutralizationActionLabels, neutralizationReasonLabels, type NeutralizationReport } from "../shared/neutralizationChanges.js";
import {
  emptyUserNeed,
  loadUserNeed,
  parseUserNeedForm,
  resetUserNeed,
  saveUserNeed,
  type UserNeed,
  type UserNeedFormValues,
} from "./userNeed.js";

import { bindPromotionAudit } from "./promotionAudit.js";
import { productPageRetailer } from "../adapters/promotionPageAdapters";

type ViewName = "home" | "needs" | "prices" | "settings" | "audit";
bindPromotionAudit();
type StatusState = "neutral" | "success" | "error";

const form = requiredElement<HTMLFormElement>("#user-need-form");
const fields = requiredElement<HTMLFieldSetElement>("#user-need-fields");
const budgetCurrencyInput = requiredElement<HTMLSelectElement>("#budget-currency");
const minBudgetInput = requiredElement<HTMLInputElement>("#min-budget");
const maxBudgetInput = requiredElement<HTMLInputElement>("#max-budget");
const mustHaveInput = requiredElement<HTMLTextAreaElement>("#must-have");
const niceToHaveInput = requiredElement<HTMLTextAreaElement>("#nice-to-have");
const excludeInput = requiredElement<HTMLTextAreaElement>("#exclude");
const saveButton = requiredElement<HTMLButtonElement>("#save-button");
const editButton = requiredElement<HTMLButtonElement>("#edit-button");
const resetButton = requiredElement<HTMLButtonElement>("#reset-button");
const comparePricesButton = requiredElement<HTMLButtonElement>("#compare-prices-button");
const refreshPricesButton = requiredElement<HTMLButtonElement>("#refresh-prices-button");
const summarySection = requiredElement<HTMLElement>("#summary-section");
const summaryState = requiredElement<HTMLElement>("#summary-state");
const summaryMinBudget = requiredElement<HTMLElement>("#summary-min-budget");
const summaryMaxBudget = requiredElement<HTMLElement>("#summary-max-budget");
const summaryMustHave = requiredElement<HTMLUListElement>("#summary-must-have");
const summaryNiceToHave = requiredElement<HTMLUListElement>("#summary-nice-to-have");
const summaryExclude = requiredElement<HTMLUListElement>("#summary-exclude");
const status = requiredElement<HTMLElement>("#status");
const needMatchSection = requiredElement<HTMLElement>("#need-match-section");
const needMatchStatus = requiredElement<HTMLElement>("#need-match-status");
const needMatchProduct = requiredElement<HTMLElement>("#need-match-product");
const needMatchExplanation = requiredElement<HTMLElement>("#need-match-explanation");
const needMatchDetails = requiredElement<HTMLElement>("#need-match-details");
const exchangeComparison = requiredElement<HTMLElement>("#exchange-comparison");
const exchangeCompare = requiredElement<HTMLButtonElement>("#exchange-compare");
const exchangeStatus = requiredElement<HTMLElement>("#exchange-status");
const priceStatus = requiredElement<HTMLElement>("#price-status");
const priceChart = requiredElement<HTMLElement>("#price-chart");
const priceBudgetLabel = requiredElement<HTMLElement>("#price-budget-label");
const officialSearchLink = requiredElement<HTMLAnchorElement>("#price-official-search");
const comparedListings = requiredElement<HTMLUListElement>("#price-listings");
const neutralizeCard = requiredElement<HTMLElement>("#neutralize-card");
const neutralizeButton = requiredElement<HTMLButtonElement>("#neutralize-button");
const neutralizeState = requiredElement<HTMLElement>("#neutralize-state");
const neutralizeHeading = requiredElement<HTMLElement>("#neutralize-heading");
const neutralizeDescription = requiredElement<HTMLElement>("#neutralize-description");
const neutralizeAiOption = requiredElement<HTMLElement>("#neutralize-ai-option");
const neutralizeAi = requiredElement<HTMLInputElement>("#neutralize-ai");
const neutralizationComparison = requiredElement<HTMLElement>("#neutralization-comparison");
const neutralizationComparisonStatus = requiredElement<HTMLElement>("#neutralization-comparison-status");
const neutralizationChanges = requiredElement<HTMLUListElement>("#neutralization-changes");
const settingsForm = requiredElement<HTMLFormElement>("#settings-form");
const providerInput = requiredElement<HTMLSelectElement>("#provider");
const modelInput = requiredElement<HTMLInputElement>("#model");
const apiKeyInput = requiredElement<HTMLInputElement>("#api-key");
const consentInput = requiredElement<HTMLInputElement>("#remote-consent");
const taiwanNeedConsentInput = requiredElement<HTMLInputElement>("#taiwan-need-ai-consent");
const usNeedConsentInput = requiredElement<HTMLInputElement>("#us-need-ai-consent");
const saveSettingsButton = requiredElement<HTMLButtonElement>("#save-settings-button");
const settingsSummary = requiredElement<HTMLElement>("#settings-summary");
const aiSetupNotice = requiredElement<HTMLButtonElement>("#ai-setup-notice");
const settingsLink = requiredElement<HTMLButtonElement>("#settings-link");

let hasSavedValue = false;
let isEditing = true;
let needMatchViewRevision = 0;
let activeTaiwanTabId: number | undefined;
let pageStateRevision = 0;
let activeProductTabId: number | undefined;
let neutralizationRevision = 0;
let priceComparisonRevision = 0;
let savedNeed = emptyUserNeed();
let priceComparisonTabId: number | undefined;
let priceComparisonWindowId: number | undefined;
let priceSearchAbort: AbortController | undefined;
let priceComparisonSupported = false;
let currentView: ViewName = "home";
let isNeutralized = false;
let localNeutralization = false;
let previousProvider = providerInput.value;
let exchangeContext: {
  signature: string;
  price: ParsedPrice;
  target: ExchangeCurrency;
  need: UserNeed;
  result: NeedMatchResult;
  source: TaiwanNeedMatchView["source"];
  converted?: ParsedPrice;
} | undefined;

for (const target of document.querySelectorAll<HTMLElement>("[data-view-target]")) {
  target.addEventListener("click", () => {
    const view = target.dataset.viewTarget;
    if (isViewName(view)) showView(view);
  });
}

comparePricesButton.addEventListener("click", () => void requestPriceComparison());
refreshPricesButton.addEventListener("click", () => void requestPriceComparison());
neutralizeButton.addEventListener("click", () => void toggleNeutralize());
providerInput.addEventListener("change", updateProviderDefault);
settingsForm.addEventListener("submit", (event) => void submitSettings(event));
exchangeCompare.addEventListener("click", () => void compareWithExchangeRate());

form.addEventListener("input", () => {
  if (!isEditing) return;
  try {
    readForm();
    setStatus("Editing user needs.", "neutral");
  } catch (error) {
    setStatus(errorMessage(error), "error");
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setBusy(true);
  try {
    const userNeed = await saveUserNeed(chrome.storage.local, readForm());
    hasSavedValue = true;
    populateForm(userNeed);
    renderSummary(userNeed);
    setEditing(false);
    if (activeTaiwanTabId !== undefined) void initializeNeedMatchAnalysis();
    setStatus("User needs saved in this browser.", "success");
  } catch (error) {
    setStatus(errorMessage(error), "error");
  } finally {
    setBusy(false);
  }
});

editButton.addEventListener("click", () => {
  hideNeedMatchAnalysis();
  void clearNeedMatchAnalysis(chrome.storage.local).catch((error) =>
    setStatus(errorMessage(error), "error"),
  );
  setEditing(true);
  minBudgetInput.focus();
  setStatus("Editing user needs.", "neutral");
});

resetButton.addEventListener("click", async () => {
  hideNeedMatchAnalysis();
  setBusy(true);
  try {
    await Promise.all([
      resetUserNeed(chrome.storage.local),
      clearNeedMatchAnalysis(chrome.storage.local),
    ]);
    const empty = emptyUserNeed();
    hasSavedValue = false;
    populateForm(empty);
    renderSummary(empty);
    setEditing(true);
    setStatus("User needs reset.", "success");
  } catch (error) {
    setStatus(errorMessage(error), "error");
  } finally {
    setBusy(false);
  }
});

if (globalThis.chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((message: unknown, sender) => {
    if (isRecord(message) && message.type === NEUTRALIZATION_UPDATED) {
      if (sender?.tab?.id !== undefined && sender.tab.id === activeProductTabId && isNeutralized) {
        void refreshNeutralization(sender.tab.id);
      }
    } else if (typeof message === "object" && message !== null && "type" in message && message.type === TAIWAN_NEED_MATCH_UPDATED) {
      if (activeTaiwanTabId !== undefined && sender.tab?.id === activeTaiwanTabId && !isEditing) void initializeNeedMatchAnalysis();
    } else if (isPriceComparisonResult(message) && currentView === "prices" && (!sender?.tab || sender.tab.id === priceComparisonTabId)) {
      renderPriceComparison(message);
    } else if (isPriceComparisonError(message) && currentView === "prices" && (!sender?.tab || sender.tab.id === priceComparisonTabId)) {
      priceStatus.textContent = message.message;
    }
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || activeTaiwanTabId !== undefined || !(NEED_MATCH_STORAGE_KEY in changes)) return;
  const value = changes[NEED_MATCH_STORAGE_KEY]?.newValue;
  needMatchViewRevision += 1;
  if (value === undefined) {
    hideNeedMatchAnalysis();
    return;
  }
  try {
    renderNeedMatchAnalysis(validateNeedMatchAnalysisState(value));
  } catch (error) {
    renderNeedMatchError(errorMessage(error));
  }
});

chrome.tabs.onActivated?.addListener(({ tabId, windowId }) => {
  if (currentView === "prices" && priceComparisonWindowId !== undefined && priceComparisonWindowId !== windowId) return;
  if (activeTaiwanTabId !== tabId && exchangeContext) hideNeedMatchAnalysis();
  if (currentView === "prices" && priceComparisonTabId !== undefined && tabId !== priceComparisonTabId) showView("home");
  void initializePageState();
});
window.addEventListener("pagehide", () => priceSearchAbort?.abort());
chrome.tabs.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (tabId === activeTaiwanTabId && changeInfo.url && exchangeContext) hideNeedMatchAnalysis();
  if (tab.active && (changeInfo.status === "complete" || changeInfo.url)) {
    void initializePageState();
  }
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void initializePageState();
});

void initialize();

async function initialize(): Promise<void> {
  await Promise.all([
    initializeUserNeed(),
    initializeSettings(),
    initializePageState(),
  ]);
  showView(initialView());
  setStatus("Dehype is ready.", "neutral");
}

async function initializeUserNeed(): Promise<void> {
  try {
    const stored = await loadUserNeed(chrome.storage.local);
    const userNeed = stored ?? emptyUserNeed();
    hasSavedValue = stored !== null;
    populateForm(userNeed);
    renderSummary(userNeed);
    setEditing(!hasSavedValue);
  } catch (error) {
    populateForm(emptyUserNeed());
    renderSummary(emptyUserNeed());
    setEditing(true);
    setStatus(errorMessage(error), "error");
  }
}

async function initializeSettings(): Promise<void> {
  try {
    const settings = await loadAiSettings(chrome.storage.local);
    if (settings.provider) {
      providerInput.value = settings.provider;
      previousProvider = settings.provider;
    }
    if (settings.model) modelInput.value = settings.model;
    if (settings.apiKey) apiKeyInput.value = settings.apiKey;
    consentInput.checked = settings.state === "remote" && settings.consentVersion === AI_REMOTE_CONSENT_VERSION;
    taiwanNeedConsentInput.checked = settings.state === "remote" && settings.taiwanNeedMatchConsent === true;
    usNeedConsentInput.checked = settings.state === "remote" && settings.usNeedMatchConsent === true;
    renderSettingsSummary(settings);
  } catch (error) {
    setStatus(errorMessage(error), "error");
  }
}

function showView(view: ViewName): void {
  const leavingPrices = currentView === "prices" && view !== "prices";
  currentView = view;
  for (const element of document.querySelectorAll<HTMLElement>("[data-view]")) {
    element.hidden = element.dataset.view !== view;
  }
  document.documentElement.scrollTop = 0;
  document.body.scrollTop = 0;
  if (leavingPrices) void exitPriceComparison();
  if (view === "needs" && activeTaiwanTabId !== undefined && !isEditing) void initializeNeedMatchAnalysis();
}

async function initializePageState(): Promise<void> {
  const revision = ++pageStateRevision;
  let taiwanTabId: number | undefined;
  activeProductTabId = undefined;
  isNeutralized = false;
  localNeutralization = false;
  priceComparisonSupported = false;
  setProductAvailability("checking");
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (revision !== pageStateRevision) return;
    if (typeof tab?.id !== "number") {
      setProductAvailability("unsupported");
      return;
    }
    const tabUrl = typeof tab.url === "string" ? tab.url : "";
    activeProductTabId = tab.id;
    localNeutralization = Boolean(productPageRetailer(tabUrl));
    priceComparisonSupported = localNeutralization || isSupportedTemuProductUrl(tabUrl) || Boolean(readTaiwanSearchLocation(tabUrl));
    if (localNeutralization) taiwanTabId = tab.id;
    try {
      const response: unknown = await chrome.tabs.sendMessage(tab.id, {
        type: "DEHYPE_GET_PAGE_STATE",
      });
      if (revision !== pageStateRevision) return;
      if (isPageStateResponse(response)) {
        localNeutralization = response.localNeutralization === true || localNeutralization;
        priceComparisonSupported = response.priceComparisonSupported ?? (response.supportedProduct || response.priceComparisonActive);
        if (localNeutralization) taiwanTabId = tab.id;
        if (!response.supportedProduct) setProductAvailability("unsupported");
        else {
          setProductAvailability("supported");
          setNeutralized(response.neutralized, response.neutralizationReport);
        }
        return;
      }
    } catch {
      // A supported tab opened before the latest extension reload can be
      // neutralized after the action injects the current content script.
    }
    if (revision !== pageStateRevision) return;
    setProductAvailability(
      localNeutralization || isSupportedTemuProductUrl(tabUrl)
        ? "supported"
        : "unsupported",
    );
  } catch {
    if (revision === pageStateRevision) setProductAvailability("unsupported");
  } finally {
    if (revision === pageStateRevision) {
      if (activeTaiwanTabId !== taiwanTabId) hideNeedMatchAnalysis();
      activeTaiwanTabId = taiwanTabId;
      void initializeNeedMatchAnalysis();
    }
  }
}

function setProductAvailability(
  availability: "checking" | "supported" | "unsupported",
): void {
  neutralizeButton.hidden = availability !== "supported";
  neutralizeAiOption.hidden = true;
  neutralizeAi.checked = false;
  if (availability !== "supported") renderNeutralizationReport(false);
  comparePricesButton.disabled = !priceComparisonSupported;
  comparePricesButton.title = priceComparisonSupported ? "" : "Open a supported product or retailer search page.";
  if (availability === "checking") {
    neutralizeState.textContent = "Checking";
    neutralizeHeading.textContent = "Checking the current page";
    neutralizeDescription.textContent = "Dehype is looking for a supported product page.";
  } else if (availability === "unsupported") {
    isNeutralized = false;
    neutralizeCard.dataset.state = "unavailable";
    neutralizeState.textContent = "Unavailable";
    neutralizeHeading.textContent = "Open a supported product";
    neutralizeDescription.textContent = "Open a product on Temu, Shopee Taiwan, momo, PChome 24h, Amazon.com, or eBay.com.";
  } else {
    setNeutralized(isNeutralized);
  }
}

async function toggleNeutralize(): Promise<void> {
  const pageRevision = pageStateRevision;
  ++neutralizationRevision;
  setBusy(true);
  setStatus(isNeutralized ? "Restoring the original page..." : "Neutralizing the current page...", "neutral");
  try {
    if (isNeutralized) {
      await sendMessageToActiveTab(chrome.tabs, chrome.scripting, { type: "DEHYPE_RESTORE_CURRENT_PRODUCT" });
      if (pageRevision !== pageStateRevision) return;
      ++neutralizationRevision;
      setNeutralized(false);
      setStatus("Original product page restored.", "success");
    } else {
      if (!localNeutralization) await saveCurrentSettings({ allowStructuralFallback: true });
      if (pageRevision !== pageStateRevision) return;
      const useAiForTaiwanRetail = localNeutralization && neutralizeAi.checked;
      neutralizeAi.checked = false;
      const result = await sendMessageToActiveTab<RebuildCurrentProductResponse>(chrome.tabs, chrome.scripting, {
        type: "DEHYPE_REBUILD_CURRENT_PRODUCT",
        ...(useAiForTaiwanRetail && { useAiForTaiwanRetail }),
      });
      if (pageRevision !== pageStateRevision) return;
      ++neutralizationRevision;
      setNeutralized(true, result.neutralizationReport);
      const message = useAiForTaiwanRetail
        ? result.source === "model"
          ? "AI rewrote product text. You can restore the original page at any time."
          : "Promotional pressure reduced locally. AI did not supply an applicable rewrite."
        : "Promotional pressure reduced on this page.";
      setStatus(message, "success");
    }
  } catch (error) {
    if (pageRevision === pageStateRevision) setStatus(errorMessage(error), "error");
  } finally {
    setBusy(false);
  }
}

async function refreshNeutralization(tabId: number): Promise<void> {
  const pageRevision = pageStateRevision;
  const revision = ++neutralizationRevision;
  try {
    const response: unknown = await chrome.tabs.sendMessage(tabId, { type: "DEHYPE_GET_PAGE_STATE" });
    if (pageRevision === pageStateRevision && revision === neutralizationRevision && isPageStateResponse(response)) {
      setNeutralized(response.neutralized, response.neutralizationReport);
    }
  } catch {
    // A navigation update will load the state from the replacement page.
  }
}

function setNeutralized(neutralized: boolean, report?: NeutralizationReport): void {
  isNeutralized = neutralized;
  neutralizeCard.dataset.state = neutralized ? "neutralized" : "ready";
  neutralizeState.textContent = neutralized ? "Neutralized ✓" : "Ready";
  neutralizeHeading.textContent = neutralized ? "Pressure reduced. Facts remain." : "Quiet this product page";
  neutralizeDescription.textContent = neutralized ? "You can restore the original page at any time."
    : localNeutralization ? "Hide identified promotions locally while keeping prices, options, and purchase controls."
    : "Remove urgency and promotional pressure without hiding the product itself.";
  neutralizeButton.textContent = neutralized ? "Restore original page" : "Neutralize this page";
  neutralizeAiOption.hidden = neutralized || !localNeutralization || neutralizeButton.hidden;
  renderNeutralizationReport(neutralized, report);
}

function renderNeutralizationReport(neutralized: boolean, report?: NeutralizationReport): void {
  neutralizationComparison.hidden = !neutralized;
  neutralizationChanges.replaceChildren();
  if (!neutralized) {
    neutralizationComparisonStatus.textContent = "";
    return;
  }
  const rows = report?.changes ?? [];
  const total = report?.total ?? 0;
  neutralizationComparisonStatus.textContent = total > rows.length ? `Showing ${rows.length} of ${total} changes.`
    : total === 0 ? "No promotional elements or text changes to list."
    : `${total} ${total === 1 ? "change" : "changes"} on this page.`;
  for (const change of rows) {
    const item = document.createElement("li");
    const reason = document.createElement("h3");
    reason.textContent = `${neutralizationActionLabels[change.action]} · ${neutralizationReasonLabels[change.reason]}`;
    const pair = document.createElement("dl");
    for (const [label, text] of [
      ["Original", change.before || "No text"],
      ["Neutralized", change.action === "hidden" ? "Hidden from view" : change.after || "No text"],
    ] as const) {
      const column = document.createElement("div");
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      description.textContent = text;
      column.append(term, description);
      pair.append(column);
    }
    item.append(reason, pair);
    neutralizationChanges.append(item);
  }
}

function updateProviderDefault(): void {
  const previousDefault = defaultModelForProvider(previousProvider);
  if (!modelInput.value.trim() || modelInput.value === previousDefault) {
    modelInput.value = defaultModelForProvider(providerInput.value);
  }
  previousProvider = providerInput.value;
}

async function submitSettings(event: SubmitEvent): Promise<void> {
  event.preventDefault();
  setBusy(true);
  try {
    const settings = await saveCurrentSettings();
    renderSettingsSummary(settings);
    setStatus("AI settings saved in this browser.", "success");
    showView("home");
  } catch (error) {
    setStatus(errorMessage(error), "error");
  } finally {
    setBusy(false);
  }
}

async function saveCurrentSettings({ allowStructuralFallback = false }: { allowStructuralFallback?: boolean } = {}): Promise<AiSettings> {
  const base = { version: AI_SETTINGS_VERSION, state: "remote" as const, provider: providerInput.value, model: modelInput.value, apiKey: apiKeyInput.value };
  const hasCredentials = modelInput.value.trim().length > 0 && apiKeyInput.value.trim().length > 0;
  if (!consentInput.checked || !hasCredentials) {
    if (!allowStructuralFallback) throw new Error("Confirm consent before enabling AI analysis.");
    await revokeUnusedProviderPermissions(chrome.permissions);
    return saveAiSettings(chrome.storage.local, { ...base, state: "unconfigured" });
  }
  const granted = await requestProviderPermission(chrome.permissions, providerInput.value);
  if (!granted) {
    if (!allowStructuralFallback) throw new Error("Provider access was not granted. Structural cleanup remains available.");
    return saveAiSettings(chrome.storage.local, { ...base, state: "unconfigured" });
  }
  await revokeUnusedProviderPermissions(chrome.permissions, providerInput.value);
  return saveAiSettings(chrome.storage.local, {
    ...base, consentVersion: AI_REMOTE_CONSENT_VERSION,
    ...(taiwanNeedConsentInput.checked && { taiwanNeedMatchConsent: true }),
    ...(usNeedConsentInput.checked && { usNeedMatchConsent: true }),
  });
}

function renderSettingsSummary(settings: AiSettings): void {
  aiSetupNotice.hidden = settings.state === "remote";
  settingsLink.hidden = settings.state !== "remote";
  settingsSummary.textContent = settings.state === "remote" ? `${providerLabel(settings.provider)} · Connected →` : "Not configured →";
}

function providerLabel(provider: string): string {
  return ({ openai: "OpenAI", gemini: "Gemini", claude: "Claude" } as Record<string, string>)[provider] ?? provider;
}

async function initializeNeedMatchAnalysis(): Promise<void> {
  if (activeTaiwanTabId !== undefined) {
    if (isEditing) return;
    const revision = ++needMatchViewRevision;
    try {
      const response: unknown = await chrome.tabs.sendMessage(activeTaiwanTabId, { type: TAIWAN_NEED_MATCH_GET });
      if (revision !== needMatchViewRevision) return;
      if (typeof response === "object" && response !== null && "type" in response && response.type === TAIWAN_NEED_MATCH_GET &&
        "view" in response && typeof response.view === "object" && response.view !== null && "result" in response.view &&
        "source" in response.view && (response.view.source === "local" || response.view.source === "model")) {
        const result = validateNeedMatchResult(response.view.result);
        renderMarketplaceNeedMatch(result, response.view.source, "exchange" in response.view ? response.view.exchange : undefined);
      } else {
        hideNeedMatchAnalysis();
      }
    } catch {
      if (revision === needMatchViewRevision) hideNeedMatchAnalysis();
    }
    return;
  }
  const revision = needMatchViewRevision;
  try {
    const analysis = await loadNeedMatchAnalysis(chrome.storage.local);
    if (analysis && revision === needMatchViewRevision) renderNeedMatchAnalysis(analysis);
  } catch (error) {
    if (revision === needMatchViewRevision) renderNeedMatchError(errorMessage(error));
  }
}

function readForm(): UserNeed {
  const values: UserNeedFormValues = { budgetCurrency: budgetCurrencyInput.value, minBudget: minBudgetInput.value, maxBudget: maxBudgetInput.value, mustHave: mustHaveInput.value, niceToHave: niceToHaveInput.value, exclude: excludeInput.value };
  return parseUserNeedForm(values);
}

function populateForm(userNeed: UserNeed): void {
  savedNeed = userNeed;
  budgetCurrencyInput.value = userNeed.budgetCurrency ?? "";
  minBudgetInput.value = budgetInputValue(userNeed.minBudget);
  maxBudgetInput.value = budgetInputValue(userNeed.maxBudget);
  mustHaveInput.value = userNeed.mustHave.join("\n");
  niceToHaveInput.value = userNeed.niceToHave.join("\n");
  excludeInput.value = userNeed.exclude.join("\n");
}

function renderSummary(userNeed: UserNeed): void {
  summaryMinBudget.textContent = budgetSummaryValue(userNeed.minBudget, userNeed.budgetCurrency);
  summaryMaxBudget.textContent = budgetSummaryValue(userNeed.maxBudget, userNeed.budgetCurrency);
  renderList(summaryMustHave, userNeed.mustHave);
  renderList(summaryNiceToHave, userNeed.niceToHave);
  renderList(summaryExclude, userNeed.exclude);
}

function renderList(target: HTMLUListElement, items: string[]): void {
  target.replaceChildren();
  if (items.length === 0) {
    const item = document.createElement("li");
    item.className = "empty-value";
    item.textContent = "Not set";
    target.append(item);
    return;
  }
  for (const value of items) {
    const item = document.createElement("li");
    item.textContent = value;
    target.append(item);
  }
}

function renderNeedMatchAnalysis(analysis: NeedMatchAnalysisState): void {
  needMatchSection.hidden = false;
  needMatchDetails.replaceChildren();
  delete needMatchStatus.dataset.matchStatus;
  if (analysis.state === "analyzing") {
    needMatchStatus.textContent = "Analyzing";
    needMatchProduct.textContent = "";
    needMatchExplanation.textContent = "Comparing this product with your saved needs...";
    return;
  }
  if (analysis.state === "error") {
    renderNeedMatchError(analysis.message);
    return;
  }
  renderNeedMatchResult(analysis.result);
}

function renderNeedMatchResult(result: NeedMatchResult, source?: TaiwanNeedMatchView["source"]): void {
  needMatchSection.hidden = false;
  needMatchDetails.replaceChildren();
  setMatchStatus(needMatchStatus, result.status);
  needMatchProduct.textContent = compactProductName(result.productName);
  needMatchExplanation.textContent = source ? `${source === "model" ? "AI-assisted" : "On-device"} · ${result.explanation}` : result.explanation;
  appendAssessmentRows("Budget", result.budget ? [{ requirement: "Budget", ...result.budget }] : []);
  appendAssessmentRows("Must have", result.mustHave);
  appendAssessmentRows("Nice to have", result.niceToHave);
  appendAssessmentRows("Exclude", result.exclude);
}

function renderNeedMatchError(message: string): void {
  resetExchangeComparison();
  needMatchSection.hidden = false;
  needMatchStatus.textContent = "Error";
  needMatchStatus.dataset.matchStatus = "mismatched";
  needMatchProduct.textContent = "";
  needMatchExplanation.textContent = message;
  needMatchDetails.replaceChildren();
}

function hideNeedMatchAnalysis(): void {
  needMatchViewRevision += 1;
  resetExchangeComparison();
  needMatchSection.hidden = true;
  needMatchProduct.textContent = "";
  needMatchExplanation.textContent = "";
  needMatchDetails.replaceChildren();
}

function renderMarketplaceNeedMatch(result: NeedMatchResult, source: TaiwanNeedMatchView["source"], exchange: unknown): void {
  const target = savedNeed.budgetCurrency;
  const retailer = typeof exchange === "object" && exchange !== null && "pageUrl" in exchange &&
    typeof exchange.pageUrl === "string" ? productPageRetailer(exchange.pageUrl) : undefined;
  if (result.budget?.status !== "unknown" || !isExchangeCurrency(target) ||
    typeof exchange !== "object" || exchange === null || !("price" in exchange) || typeof exchange.price !== "string" ||
    !("pageUrl" in exchange) || (retailer !== "amazon" && retailer !== "ebay")) {
    resetExchangeComparison();
    renderNeedMatchResult(result, source);
    return;
  }
  const price = parseMarketplacePrice(exchange.price);
  if (!price || !isExchangeCurrency(price.currency) || price.currency === target) {
    resetExchangeComparison();
    renderNeedMatchResult(result, source);
    return;
  }
  const signature = JSON.stringify([activeTaiwanTabId, exchange.pageUrl, "variant" in exchange ? exchange.variant : null,
    price.priceStr, target, savedNeed.minBudget, savedNeed.maxBudget]);
  if (exchangeContext?.signature !== signature) {
    resetExchangeComparison();
    exchangeContext = { signature, price, target, need: savedNeed, result, source };
  } else {
    exchangeContext.result = result;
    exchangeContext.source = source;
  }
  exchangeComparison.hidden = false;
  renderExchangeResult(exchangeContext);
}

function resetExchangeComparison(): void {
  exchangeContext = undefined;
  exchangeComparison.hidden = true;
  exchangeCompare.disabled = false;
  exchangeStatus.textContent = "";
}

function renderExchangeResult(context: NonNullable<typeof exchangeContext>): void {
  const converted = context.converted;
  if (!converted) {
    renderNeedMatchResult(context.result, context.source);
    return;
  }
  const budget = assessBudget(context.need, converted);
  if (budget) {
    const within = budget.status === "matched" ? "在預算內" : "超出預算範圍";
    budget.explanation = `原標價 ${context.price.priceStr}，換算約 ${converted.priceStr}，${within}。`;
  }
  renderNeedMatchResult(summarizeTaiwanNeedMatch({ ...context.result, budget }), context.source);
}

async function compareWithExchangeRate(): Promise<void> {
  const context = exchangeContext;
  if (!context || exchangeCompare.disabled) return;
  delete context.converted;
  renderExchangeResult(context);
  exchangeCompare.disabled = true;
  exchangeStatus.textContent = "正在查詢最新可用匯率…";
  try {
    const quote = await fetchExchangeRate();
    if (exchangeContext !== context) return;
    context.converted = convertExchangePrice(context.price, context.target, quote);
    const updated = new Intl.DateTimeFormat("zh-TW", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Taipei" })
      .format(new Date(quote.updatedAt));
    const rateLabel = quote.source === "cbc" ? `央行 ${quote.rateDate} 收盤匯率` : `Frankfurter ${quote.rateDate} 參考匯率`;
    exchangeStatus.textContent = `1 USD = ${quote.twdPerUsd} TWD · ${rateLabel} · Dehype 更新 ${updated}（台灣時間）`;
    renderExchangeResult(context);
  } catch (error) {
    if (exchangeContext === context) exchangeStatus.textContent = errorMessage(error);
  } finally {
    if (exchangeContext === context) exchangeCompare.disabled = false;
  }
}

function appendAssessmentRows(title: string, items: NeedMatchItem[]): void {
  const list = document.createElement("ul");
  list.className = "assessment-list";
  if (items.length === 0) list.append(createAssessmentRow(title, "unknown"));
  else for (const item of items) list.append(createAssessmentRow(item.requirement, item.status, item.explanation));
  needMatchDetails.append(list);
}

function createAssessmentRow(label: string, matchStatus: NeedMatchStatus, explanation?: string): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "assessment-row";
  item.dataset.matchStatus = matchStatus;
  item.setAttribute("aria-label", `${label}: ${matchStatus}`);
  const icon = document.createElement("span");
  icon.className = "assessment-icon";
  icon.textContent = matchStatus === "matched" ? "✓" : matchStatus === "mismatched" ? "✕" : "?";
  icon.dataset.matchStatus = matchStatus;
  icon.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "assessment-label";
  text.textContent = label;
  if (explanation) {
    const detail = document.createElement("small");
    detail.className = "assessment-explanation";
    detail.textContent = explanation;
    text.append(detail);
  }
  item.append(icon, text);
  return item;
}

function setMatchStatus(element: HTMLElement, matchStatus: NeedMatchStatus): void {
  element.textContent = matchStatus;
  element.dataset.matchStatus = matchStatus;
}

function compactProductName(productName: string): string {
  const compacted = productName.replace(/\b2D\s+Flat\s+Printing\b/gi, " ").replace(/\b2D\s+Flat\b/gi, " ").replace(/\bWomen's\b/gi, " ").replace(/\bLadies\b/gi, " ").replace(/\bElegant\s+Comfortable\b/gi, " ").replace(/\bDoll\s+Shirt\b/gi, " ").replace(/\bChic\b/gi, " ").replace(/\bTop\s+Fun\b/gi, " ").replace(/\bPattern\s+Design\b/gi, " ").replace(/\bMulticolor\s+Casual\s+Party\s+Travel\s+Birthday\b/gi, " ").replace(/\b(3\/4\s+Sleeve)\s+\1\b/gi, "$1").replace(/[,\s]+/g, " ").trim();
  return (compacted || productName).split(/\s+/).filter(Boolean).slice(0, 7).join(" ");
}

function setEditing(editing: boolean): void {
  isEditing = editing;
  fields.hidden = !editing;
  fields.disabled = !editing;
  saveButton.hidden = !editing;
  saveButton.disabled = !editing;
  editButton.hidden = editing || !hasSavedValue;
  editButton.disabled = editing || !hasSavedValue;
  summarySection.hidden = editing || !hasSavedValue;
  summaryState.textContent = "Saved";
}

function setBusy(busy: boolean): void {
  saveButton.disabled = busy || !isEditing;
  editButton.disabled = busy || isEditing || !hasSavedValue;
  resetButton.disabled = busy;
  comparePricesButton.disabled = busy || !priceComparisonSupported;
  refreshPricesButton.disabled = busy;
  neutralizeButton.disabled = busy;
  neutralizeAi.disabled = busy;
  saveSettingsButton.disabled = busy;
}

async function requestPriceComparison(): Promise<void> {
  const revision = ++priceComparisonRevision;
  priceSearchAbort?.abort();
  const controller = new AbortController();
  priceSearchAbort = controller;
  clearPriceComparisonView();
  setBusy(true);
  showView("prices");
  priceStatus.textContent = "Comparing prices...";
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (typeof tab?.id !== "number") throw new Error("Open a supported product page first.");
    if (controller.signal.aborted) return;
    priceComparisonTabId = tab.id;
    priceComparisonWindowId = tab.windowId;
    let response: unknown = await chrome.tabs.sendMessage(tab.id, { type: "DEHYPE_PRICE_COMPARISON" });
    if (controller.signal.aborted) return;
    if (isTaiwanPriceSearchPlan(response)) {
      const plan = response;
      officialSearchLink.href = taiwanSearchUrl(plan.retailer, plan.searchKeyword);
      officialSearchLink.hidden = false;
      priceStatus.textContent = `正在搜尋 ${retailers[plan.retailer]}「${plan.searchKeyword}」…`;
      response = await compareTaiwanPrices(chrome.tabs, plan, controller.signal, chrome.windows);
      if (!response) {
        officialSearchLink.href = taiwanSearchUrl(plan.retailer, plan.fallbackKeyword ?? plan.searchKeyword);
        throw new Error("尚未讀到可比較的標價。你可以開啟官方搜尋頁，查看是否需要驗證或調整關鍵字，再執行比價。");
      }
    }
    if (revision !== priceComparisonRevision || currentView !== "prices") return;
    if (isPriceComparisonResult(response)) renderPriceComparison(response);
    else if (isPriceComparisonError(response)) priceStatus.textContent = response.message;
    else throw new Error("The price comparison returned an invalid response.");
  } catch (error) {
    if (revision === priceComparisonRevision && currentView === "prices") {
      priceStatus.textContent = errorMessage(error);
    }
  } finally {
    if (priceSearchAbort === controller) {
      priceSearchAbort = undefined;
      setBusy(false);
    }
  }
}

async function exitPriceComparison(): Promise<void> {
  priceComparisonRevision += 1;
  priceSearchAbort?.abort();
  const tabId = priceComparisonTabId;
  priceComparisonTabId = undefined;
  priceComparisonWindowId = undefined;
  clearPriceComparisonView();
  try {
    if (typeof tabId === "number") {
      await chrome.tabs.sendMessage(tabId, { type: "DEHYPE_RETURN_FROM_SEARCH" });
    }
  } catch {
    // There may be no active comparison or the tab may be navigating back.
  } finally {
    window.setTimeout(() => void initializePageState(), 350);
  }
}

function clearPriceComparisonView(): void {
  priceStatus.textContent = "";
  priceBudgetLabel.textContent = "";
  priceChart.replaceChildren();
  officialSearchLink.hidden = true;
  officialSearchLink.removeAttribute("href");
  comparedListings.hidden = true;
  comparedListings.replaceChildren();
  requiredElement<HTMLElement>("#price-min").textContent = "—";
  requiredElement<HTMLElement>("#price-median").textContent = "—";
  requiredElement<HTMLElement>("#price-max").textContent = "—";
}

function renderPriceComparison(data: PriceComparisonResult): void {
  showView("prices");
  priceStatus.textContent = data.retailer
    ? `${retailers[data.retailer]}站內關鍵字「${data.searchKeyword}」有 ${data.products.length} 筆可比標價。${data.products.length < 3 ? "樣本偏少。" : ""}金額未另扣優惠券或加入運費。`
    : "";
  if (data.retailer) {
    const retailer = data.retailer;
    officialSearchLink.href = taiwanSearchUrl(retailer, data.searchKeyword);
    officialSearchLink.hidden = false;
    comparedListings.replaceChildren(...data.products.slice(0, 10).flatMap((product) => {
      const target = product.productUrl && taiwanSearchProductLink(retailer, product.productUrl);
      if (!target) return [];
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = target.productUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = product.name;
      const price = document.createElement("strong");
      price.textContent = formatPrice(product.price, product.currency);
      item.append(link, price);
      return [item];
    }));
    comparedListings.hidden = comparedListings.childElementCount === 0;
  }
  requiredElement<HTMLElement>("#price-min").textContent = formatPrice(data.min, data.products[0]?.currency);
  requiredElement<HTMLElement>("#price-median").textContent = formatPrice(data.median, data.products[0]?.currency);
  requiredElement<HTMLElement>("#price-max").textContent = formatPrice(data.max, data.products[0]?.currency);
  const currency = data.products[0]?.currency ?? "unknown currency";
  const matchingCurrency = !data.referenceCurrency || data.referenceCurrency === currency;
  priceBudgetLabel.textContent = matchingCurrency ? budgetLabel(savedNeed, currency) : `商品幣別 ${data.referenceCurrency}，搜尋結果幣別 ${currency}`;
  const bins = createPriceBins(data.products.map(({ price }) => price));
  priceChart.replaceChildren(...createPriceBars(bins, currency, matchingCurrency ? savedNeed : undefined));
}

export function createPriceBars(bins: PriceBin[], currency: string, userNeed?: Pick<UserNeed, "minBudget" | "maxBudget" | "budgetCurrency">): HTMLElement[] {
  const maximumCount = Math.max(...bins.map(({ count }) => count), 1);
  return bins.map((bin) => {
    const inBudget = userNeed?.budgetCurrency === currency &&
      isBinInBudget(bin, userNeed.minBudget, userNeed.maxBudget);
    const group = document.createElement("div");
    group.className = `price-bar-group${inBudget ? " in-budget" : ""}`;
    const column = document.createElement("div");
    column.className = `price-bar-column${inBudget ? " in-budget" : ""}`;
    if (inBudget) {
      column.title = "Within your budget range";
      column.setAttribute("aria-label", "Within budget range");
    }
    const count = document.createElement("span");
    count.className = "price-bar-count";
    count.textContent = String(bin.count);
    const bar = document.createElement("span");
    bar.className = "price-bar";
    bar.style.height = `${(bin.count / maximumCount) * 100}%`;
    column.append(count, bar);
    const label = document.createElement("span");
    label.className = "price-bar-label";
    label.textContent = `${formatPrice(bin.lower, currency)}-${formatPrice(bin.upper, currency)}`;
    group.append(column, label);
    return group;
  });
}

function budgetLabel(userNeed: UserNeed, currency: string): string {
  if (userNeed.minBudget === null && userNeed.maxBudget === null) return "";
  if (!userNeed.budgetCurrency) return "Choose your saved budget currency to compare prices.";
  if (userNeed.budgetCurrency !== currency) return `Budget in ${userNeed.budgetCurrency} · listings in ${currency}`;
  const minimum = userNeed.minBudget === null ? "no min" : formatPrice(userNeed.minBudget, currency);
  const maximum = userNeed.maxBudget === null ? "no max" : formatPrice(userNeed.maxBudget, currency);
  return `Budget: ${minimum} - ${maximum}`;
}

function formatPrice(value: number, currency = ""): string {
  if (currency === "TWD") return `NT$${value.toLocaleString("zh-TW", { maximumFractionDigits: 2 })}`;
  return `${value.toFixed(2)} ${currency}`.trim();
}

function isPriceComparisonResult(value: unknown): value is PriceComparisonResult {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_RESULT" && (value.source === "api" || value.source === "dom") &&
    (value.retailer === undefined || isRetailer(value.retailer)) && Array.isArray(value.products) && typeof value.productName === "string" &&
    typeof value.searchKeyword === "string" && typeof value.min === "number" && typeof value.max === "number" && typeof value.median === "number";
}

function isPriceComparisonError(value: unknown): value is { type: string; message: string } {
  return isRecord(value) && value.type === "DEHYPE_PRICE_COMPARISON_ERROR" && typeof value.message === "string";
}

function isPageStateResponse(value: unknown): value is GetPageStateResponse {
  return isRecord(value) &&
    value.type === "DEHYPE_PAGE_STATE_RESULT" &&
    typeof value.neutralized === "boolean" &&
    typeof value.priceComparisonActive === "boolean" &&
    (value.priceComparisonSupported === undefined || typeof value.priceComparisonSupported === "boolean") &&
    typeof value.supportedProduct === "boolean" &&
    (value.neutralizationReport === undefined || isNeutralizationReport(value.neutralizationReport)) &&
    (value.localNeutralization === undefined || typeof value.localNeutralization === "boolean") &&
    (value.retailer === undefined || isRetailer(value.retailer));
}

function isViewName(value: string | undefined): value is ViewName {
  return value === "home" || value === "needs" || value === "prices" || value === "settings" || value === "audit";
}

function initialView(): ViewName {
  const requested = window.location.hash.replace(/^#/, "");
  return isViewName(requested) ? requested : "home";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function setStatus(message: string, state: StatusState): void {
  status.textContent = message;
  status.dataset.state = state;
}

function budgetInputValue(value: number | null): string { return value === null ? "" : String(value); }
function budgetSummaryValue(value: number | null, currency?: string): string {
  if (value === null) return "Not set";
  return currency ? formatPrice(value, currency) : `${value} (choose currency)`;
}
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }

function requiredElement<ElementType extends Element>(selector: string): ElementType {
  const element = document.querySelector<ElementType>(selector);
  if (!element) throw new Error(`Side Panel element not found: ${selector}`);
  return element;
}
