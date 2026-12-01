import {
  createDecisionEvent,
  productSnapshotFromInfo,
  type DecisionAction,
  type DecisionEvent,
  type PersuasionRecord,
} from "../shared/decisionReplay";
import type { ProductInfo } from "../shared/productInfo";
import { cleanAuditText } from "../shared/promotionAudit";
import {
  DEHYPE_ELEMENT_ID,
  type NeutralizationTarget,
  type ProductAdapter,
} from "../adapters/productAdapter";

type ReplayAdapter = Pick<ProductAdapter, "isSupportedPage" | "findNeutralizationTargets"> & {
  extractProductInfo(document: Document, url: string): ProductInfo & { selectedVariant?: string };
  isLinkSourcePage?(url: string): boolean;
  isProductReadyForReplay?(document: Document, product: ProductInfo): boolean;
  findInteractionRoot?(document: Document): HTMLElement | undefined;
};

interface ReplayRecorderOptions {
  document: Document;
  adapter: ReplayAdapter;
  sendEvent?: (event: DecisionEvent) => void;
  now?: () => number;
}

interface ActiveView {
  productId: string;
  snapshot: ReturnType<typeof productSnapshotFromInfo>;
  startedAt: number;
  event: DecisionEvent;
  variantEvent?: DecisionEvent;
}

const replayElementIds = new WeakMap<Element, string>();
const AMAZON_VARIANT_SETTLE_MS = 900;
const AMAZON_VARIANT_INTERACTION_MS = 4500;

export class DecisionReplayRecorder {
  private readonly document: Document;
  private readonly adapter: ReplayAdapter;
  private readonly sendEvent: (event: DecisionEvent) => void;
  private readonly now: () => number;
  private readonly onClickBound: (event: MouseEvent) => void;
  private readonly onChangeBound: (event: Event) => void;
  private readonly onNavigationBound: () => void;
  private readonly onPageHideBound: () => void;
  private readonly onVisibilityBound: () => void;
  private readonly navigation: EventTarget | undefined;
  private observer: MutationObserver | undefined;
  private refreshTimer: number | undefined;
  private amazonVariantTimer: number | undefined;
  private amazonVariantCandidate: { productId: string; variant: string | undefined; ready: boolean } | undefined;
  private amazonVariantInteractionUntil = 0;
  private activeView: ActiveView | undefined;
  private currentUrl = "";
  private stopped = false;
  private originalPushState?: History["pushState"];
  private originalReplaceState?: History["replaceState"];

  public constructor(options: ReplayRecorderOptions) {
    this.document = options.document;
    this.adapter = options.adapter;
    this.sendEvent = options.sendEvent ?? ((event) => {
      void globalThis.chrome?.runtime?.sendMessage({
        type: "DEHYPE_REPLAY_APPEND_EVENT",
        event,
      }).catch(() => {
        // Extension reloads and tab closure can end the message channel.
      });
    });
    this.now = options.now ?? (() => Date.now());
    this.onClickBound = (event) => this.recordClick(event);
    this.onChangeBound = (event) => this.recordChange(event);
    this.onNavigationBound = () => this.scheduleRefresh();
    this.onPageHideBound = () => this.adapter.isLinkSourcePage ? this.finishActiveView(this.now()) : this.stop();
    this.onVisibilityBound = () => this.refresh();
    this.navigation = (window as Window & { navigation?: EventTarget }).navigation;
  }

  public start(): void {
    if (this.stopped) return;
    this.currentUrl = globalThis.location?.href ?? "";
    this.document.addEventListener("click", this.onClickBound, true);
    this.document.addEventListener("change", this.onChangeBound, true);
    window.addEventListener("popstate", this.onNavigationBound);
    window.addEventListener("hashchange", this.onNavigationBound);
    this.navigation?.addEventListener("currententrychange", this.onNavigationBound);
    window.addEventListener("pagehide", this.onPageHideBound);
    if (this.adapter.isLinkSourcePage) {
      this.document.addEventListener("visibilitychange", this.onVisibilityBound);
      window.addEventListener("pageshow", this.onVisibilityBound);
    }
    this.originalPushState = history.pushState;
    this.originalReplaceState = history.replaceState;
    history.pushState = (...args) => {
      const result = this.originalPushState?.apply(history, args);
      this.onNavigationBound();
      return result;
    };
    history.replaceState = (...args) => {
      const result = this.originalReplaceState?.apply(history, args);
      this.onNavigationBound();
      return result;
    };
    this.observer = new MutationObserver(() => this.scheduleRefresh());
    this.observer.observe(this.document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      ...(this.adapter.isLinkSourcePage && { attributes: true, attributeFilter: ["aria-checked", "aria-pressed", "aria-selected", "class", "data-dehype-suppressed", "hidden", "aria-hidden"] }),
    });
    this.refresh();
  }

  public stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.observer?.disconnect();
    if (this.refreshTimer !== undefined) window.clearTimeout(this.refreshTimer);
    this.clearAmazonVariantCandidate();
    this.document.removeEventListener("click", this.onClickBound, true);
    this.document.removeEventListener("change", this.onChangeBound, true);
    window.removeEventListener("popstate", this.onNavigationBound);
    window.removeEventListener("hashchange", this.onNavigationBound);
    this.navigation?.removeEventListener("currententrychange", this.onNavigationBound);
    window.removeEventListener("pagehide", this.onPageHideBound);
    this.document.removeEventListener("visibilitychange", this.onVisibilityBound);
    window.removeEventListener("pageshow", this.onVisibilityBound);
    if (this.originalPushState) history.pushState = this.originalPushState;
    if (this.originalReplaceState) history.replaceState = this.originalReplaceState;
    this.finishActiveView(this.now());
  }

  public refresh(): void {
    if (this.stopped) return;
    const url = globalThis.location?.href ?? this.currentUrl;
    if ((this.adapter.isLinkSourcePage && this.document.visibilityState !== "visible") || !this.adapter.isSupportedPage(url)) {
      this.finishActiveView(this.now());
      this.currentUrl = url;
      return;
    }
    let productInfo: ReturnType<ReplayAdapter["extractProductInfo"]>;
    try {
      productInfo = this.adapter.extractProductInfo(this.document, url);
    } catch {
      return;
    }
    if (this.adapter.isProductReadyForReplay?.(this.document, productInfo) === false) return;
    const snapshot = productSnapshotFromInfo(
      url,
      productInfo,
      this.now(),
      this.persuasionRecords(),
    );
    const previousAmazon = snapshot.retailer === "amazon" && this.activeView?.snapshot.retailer === "amazon"
      ? this.activeView.snapshot : undefined;
    const changedAmazonVariant = previousAmazon && snapshot.selectedVariant &&
      snapshot.selectedVariant !== previousAmazon.selectedVariant;
    if (changedAmazonVariant && snapshot.productId === previousAmazon.productId &&
      snapshot.viewedAt >= this.amazonVariantInteractionUntil) {
      // Swatch previews can replace the displayed label without changing the selected offer.
      this.clearAmazonVariantCandidate();
      return;
    }
    if (previousAmazon && (changedAmazonVariant || snapshot.productId !== previousAmazon.productId)) {
      if (!this.isAmazonVariantSettled(snapshot)) return;
    } else {
      this.clearAmazonVariantCandidate();
    }
    if (this.activeView?.productId === snapshot.productId) {
      const previous = this.activeView.snapshot;
      if (this.adapter.isLinkSourcePage && previous.persuasion?.length) {
        const encountered = new Map(previous.persuasion.map((record) => [record.elemId, record]));
        for (const record of snapshot.persuasion ?? []) {
          const existing = encountered.get(record.elemId);
          encountered.set(record.elemId, { ...record, neutralized: Boolean(existing?.neutralized || record.neutralized) });
        }
        snapshot.persuasion = [...encountered.values()].slice(0, 12);
      }
      if (snapshot.selectedVariant && snapshot.selectedVariant !== previous.selectedVariant) {
        const event = createDecisionEvent("VARIANT_CHANGE", snapshot.viewedAt, { productId: snapshot.productId, product: snapshot });
        this.activeView.variantEvent = event;
        this.amazonVariantInteractionUntil = 0;
        this.emit(event);
      } else if ((snapshot.retailer === "amazon" || snapshot.retailer === "shopee") &&
        snapshot.currentPrice && snapshot.currentPrice !== previous.currentPrice) {
        this.updateReplayPrice(this.activeView, snapshot);
      }
      this.activeView.snapshot = snapshot;
      this.currentUrl = url;
      return;
    }
    this.finishActiveView(snapshot.viewedAt);
    const event = createDecisionEvent("PRODUCT_VIEW", snapshot.viewedAt, {
      productId: snapshot.productId,
      product: snapshot,
    });
    const variantEvent = changedAmazonVariant
      ? createDecisionEvent("VARIANT_CHANGE", snapshot.viewedAt, { productId: snapshot.productId, product: snapshot })
      : undefined;
    this.activeView = {
      productId: snapshot.productId,
      snapshot,
      startedAt: snapshot.viewedAt,
      event,
      ...(variantEvent && { variantEvent }),
    };
    this.currentUrl = url;
    this.emit(event);
    if (variantEvent) this.emit(variantEvent);
  }

  public stopActiveView(leftAt?: number, eventId?: string): void {
    if (eventId && this.activeView?.event.id !== eventId) return;
    this.finishActiveView(leftAt ?? this.now());
  }

  private scheduleRefresh(): void {
    if (this.adapter.isLinkSourcePage && this.refreshTimer !== undefined) return;
    if (this.refreshTimer !== undefined) window.clearTimeout(this.refreshTimer);
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = undefined;
      this.refresh();
    }, 150);
  }

  private finishActiveView(leftAt: number): void {
    this.clearAmazonVariantCandidate();
    this.amazonVariantInteractionUntil = 0;
    const activeView = this.activeView;
    if (!activeView) return;
    const { snapshot, event } = activeView;
    const product = snapshot.retailer === "amazon" && event.product
      ? { ...event.product, ...(snapshot.persuasion && { persuasion: snapshot.persuasion }) }
      : snapshot;
    this.emit({
      ...event,
      product,
      leftAt,
      durationMs: Math.max(0, leftAt - activeView.startedAt),
    });
    this.activeView = undefined;
  }

  private updateReplayPrice(activeView: ActiveView, snapshot: ActiveView["snapshot"]): void {
    // These stores can update the selected option before replacing its displayed price.
    const event = activeView.variantEvent ?? activeView.event;
    if (event.product?.selectedVariant !== snapshot.selectedVariant) return;
    const updated = { ...event, product: { ...snapshot, viewedAt: event.timestamp } };
    if (activeView.variantEvent) {
      activeView.variantEvent = updated;
      if (activeView.event.product?.selectedVariant === snapshot.selectedVariant) {
        activeView.event = { ...activeView.event, product: { ...snapshot, viewedAt: activeView.event.timestamp } };
        this.emit(activeView.event);
      }
    } else activeView.event = updated;
    this.emit(updated);
  }

  private isAmazonVariantSettled(snapshot: ActiveView["snapshot"]): boolean {
    const candidate = this.amazonVariantCandidate;
    if (candidate?.productId === snapshot.productId && candidate.variant === snapshot.selectedVariant) {
      return candidate.ready;
    }
    this.clearAmazonVariantCandidate();
    const next = { productId: snapshot.productId, variant: snapshot.selectedVariant, ready: false };
    this.amazonVariantCandidate = next;
    this.amazonVariantTimer = window.setTimeout(() => {
      next.ready = true;
      this.refresh();
    }, AMAZON_VARIANT_SETTLE_MS);
    return false;
  }

  private clearAmazonVariantCandidate(): void {
    if (this.amazonVariantTimer !== undefined) window.clearTimeout(this.amazonVariantTimer);
    this.amazonVariantTimer = undefined;
    this.amazonVariantCandidate = undefined;
  }

  private recordClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const scoped = Boolean(this.adapter.isLinkSourcePage);
    const url = globalThis.location?.href ?? this.currentUrl;
    if (this.adapter.isLinkSourcePage && (!event.isTrusted || this.document.visibilityState !== "visible" || !this.adapter.isLinkSourcePage(url))) return;
    if (this.recordAmazonVariantInteraction(target)) return;
    const productLink = findProductLink(target, this.adapter);
    if (productLink) {
      if (this.activeView) this.finishActiveView(this.now());
      const rawName = productNameForLink(productLink);
      const productName = scoped ? cleanAuditText(rawName) : rawName;
      if (productName) {
        const product = productSnapshotFromInfo(
          productLink.href,
          { name: { id: "replay-click-name", value: productName } },
          this.now(),
        );
        this.emit(
          createDecisionEvent("PRODUCT_CLICK", product.viewedAt, {
            productId: product.productId,
            product,
          }),
        );
      }
      return;
    }

    if (scoped) {
      const surface = this.adapter.findInteractionRoot?.(this.document);
      if (!surface?.contains(target)) return;
      this.refresh();
      if (!this.activeView) return;
    }
    const action = scoped ? taiwanReplayAction(target) : actionForElement(target);
    if (scoped && !action) this.scheduleRefresh();
    if (!action) return;
    const elemId = elementId(target);
    this.emit(
      createDecisionEvent(action, this.now(), {
        ...(this.activeView?.productId
          ? { productId: this.activeView.productId }
          : {}),
        ...(this.activeView?.snapshot
          ? { product: this.activeView.snapshot }
          : {}),
        ...(elemId ? { elemId } : {}),
      }),
    );
  }

  private recordChange(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element) || !this.activeView) return;
    if (event.isTrusted && this.recordAmazonVariantInteraction(target)) return;
    if (this.adapter.findInteractionRoot) {
      if (event.isTrusted && this.adapter.findInteractionRoot(this.document)?.contains(target) && isVariantControl(target)) this.scheduleRefresh();
      return;
    }
    const elemId = elementId(target);
    if (!elemId || !isVariantControl(target)) return;
    this.emit(
      createDecisionEvent("PRODUCT_CLICK", this.now(), {
        productId: this.activeView.productId,
        elemId,
      }),
    );
    this.scheduleRefresh();
  }

  private persuasionRecords(): PersuasionRecord[] {
    const targets = this.adapter.findNeutralizationTargets(this.document);
    return targets.map((target) => persuasionRecord(target, Boolean(this.adapter.isLinkSourcePage)));
  }

  private recordAmazonVariantInteraction(target: Element): boolean {
    if (this.activeView?.snapshot.retailer !== "amazon" ||
      !target.closest('#twister, [id^="inline-twister"], [id^="variation_"]') ||
      !target.closest('button, a, select, input, [role="radio"], [role="option"]')) return false;
    this.amazonVariantInteractionUntil = this.now() + AMAZON_VARIANT_INTERACTION_MS;
    this.scheduleRefresh();
    return true;
  }

  private emit(event: DecisionEvent): void {
    this.sendEvent(event);
  }
}

function actionForElement(element: Element): DecisionAction | undefined {
  const clickable = element.closest("button, [role=button], a");
  if (!clickable) return undefined;
  const text = (clickable.textContent ?? "").replace(/\s+/g, " ").trim();
  if (/^(?:add to cart|add to bag|加入購物車|加入购物车)$/i.test(text)) {
    return "ADD_TO_CART";
  }
  if (/^(?:remove from cart|移除購物車|移除购物车)$/i.test(text)) {
    return "REMOVE_FROM_CART";
  }
  if (/^(?:checkout|buy now|立即購買|立即购买)$/i.test(text)) return "CHECKOUT";
  return undefined;
}

export function taiwanReplayAction(element: Element): DecisionAction | undefined {
  const control = element.closest('button, [role="button"], a, [data-regression^="product_button_"], input[type="button"], #add-to-cart-button, #buy-now-button');
  if (!control || control.matches(':disabled, [aria-disabled="true"]')) return undefined;
  const regression = control.getAttribute("data-regression");
  if (regression === "product_button_addToCart" || control.matches('#add-to-cart-button, #atcBtn_btn_1')) return "ADD_TO_CART";
  if (regression === "product_button_buyNow" || control.matches('#buy-now-button, #binBtn_btn_1')) return "CHECKOUT";
  const inputValue = control instanceof HTMLInputElement ? control.value : undefined;
  for (const label of [control.getAttribute("aria-label"), control.getAttribute("title"), inputValue, control.textContent]) {
    const text = label?.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (/^(?:加入購物車|加入購物袋|放入購物車|加到購物車|Add to cart|Add to bag)$/i.test(text)) return "ADD_TO_CART";
    if (/^(?:立即購買|直接購買|立即訂購|結帳|Buy (?:it )?now|Checkout)$/i.test(text)) return "CHECKOUT";
    if (/^(?:移除購物車|從購物車移除|Remove from cart)$/i.test(text)) return "REMOVE_FROM_CART";
  }
  return undefined;
}

function isVariantControl(element: Element): boolean {
  return Boolean(
    element.matches(
      'select, input[type="radio"], input[type="checkbox"], [role="radio"], [role="option"]',
    ) || element.closest('[data-testid*="variant" i], [data-variant]'),
  );
}

function elementId(element: Element): string | undefined {
  const existing = element.closest(`[${DEHYPE_ELEMENT_ID}]`);
  if (existing) return existing.getAttribute(DEHYPE_ELEMENT_ID) ?? undefined;
  return undefined;
}

function persuasionRecord(target: NeutralizationTarget, redact: boolean): PersuasionRecord {
  const id = replayElementId(target.element);
  const originalText = (target.element.textContent ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return {
    elemId: id,
    persuasionType: target.reason,
    strength: "rule-detected",
    originalText: redact ? cleanAuditText(originalText) : originalText,
    neutralized: Boolean(
      target.element.hasAttribute("data-dehype-suppressed") ||
        target.element.hasAttribute("data-dehype-deemphasized"),
    ),
  };
}

function replayElementId(element: Element): string {
  const existing = replayElementIds.get(element);
  if (existing) return existing;
  const id = `replay-${globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;
  replayElementIds.set(element, id);
  return id;
}

function findProductLink(
  element: Element,
  adapter: ReplayAdapter,
): HTMLAnchorElement | undefined {
  const link = element.closest("a[href]");
  return link instanceof HTMLAnchorElement && adapter.isSupportedPage(link.href)
    ? link
    : undefined;
}

function productNameForLink(link: HTMLAnchorElement): string {
  const accessibleName =
    link.getAttribute("aria-label") ?? link.getAttribute("title") ?? "";
  const imageAlt = link.querySelector("img[alt]")?.getAttribute("alt") ?? "";
  const text = (link.textContent ?? "").replace(/\s+/g, " ").trim();
  return [accessibleName, text, imageAlt]
    .map((value) => value.replace(/\s+/g, " ").trim())
    .find((value) => value.length > 0) ?? "";
}
