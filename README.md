# Dehype2.0 for AI OpenBuild

## AI OpenBuild edition

The OpenBuild edition adds a local-versus-AI verdict comparison and downloadable
promotion reports. The hosted reviewer can replay a recorded response from a
real on-device Qwen run on the **Coupon eligibility wording** sample. See the
submission notes for running the same sample with Qwen locally. The Chrome
extension can also use your configured remote provider after you opt in.

[Try the reviewer](https://dehype2-openbuild-demo.jiluen-jang.chatgpt.site/) ·
[Watch live Qwen inference (38 seconds)](https://youtu.be/8PoRr2P4Q3k) ·
[Watch the full project walkthrough](https://youtu.be/bW91XzIA8k0)

See [AI OpenBuild submission notes](docs/ai-openbuild-submission.md) for the
original Dehype baseline, work reused from SLAY HACKS, and the OpenBuild changes.

## SLAY HACKS entry · Promotion check

Dehype helps online shoppers understand what a Temu promotion actually says about
the item they selected. The new Promotion check reads a bounded set of offer
phrases and product-page terms, then shows which wording the page supports,
which offers have conditions, and which claims lack sufficient evidence.

This entry builds on the MIT-licensed Dehype project, baseline
[`10cec2f`](https://github.com/ilsao/Dehype/commit/10cec2fe402eac25027ee9dd1224d6e57294c066).
Neutralize, User Need, price comparison, and Decision Replay are baseline
features. This entry adds the promotion snapshot, evidence checks, optional AI
classification, side panel, and bundled demo cases. Original project credits
and license are retained below.

### Taiwan retailer promotion checks

In the extension's **Promotion check**, select **目前的商品頁** on a Taiwan
Shopee, momo or PChome 24h product detail page. The check shows the product name,
selected variant and page price when available, along with visible offer terms.
It distinguishes Shopee coupons and coins, momo item and store coupons and
point rewards, and PChome card registration and P-coin offers. The page wording
is shown with any detected minimum, cap, expiry and requirements. Eligibility
stays unknown when account, cart, or checkout conditions cannot be established.
On Shopee, click a seller voucher amount to open the voucher list before running
the check. While the list is visible, Dehype reads each voucher's own minimum
and terms. Vouchers with the same discount can have different minimums.

If the wording is on an activity page, requires login, or does not appear in the
check, select **貼上蝦皮條款**, **貼上 momo 條款** or **貼上 PChome 24h 條款**.
Paste one offer and its conditions per line. The extension checks this text on
the device and marks it as user-supplied wording in the results and report.

The side panel and downloadable text report keep current item discounts,
shipping discounts, and later rewards in separate sections. Each offer
includes its page wording, the selected variant if known, and where to
verify outstanding requirements.

Chrome loads the reader on supported product URL patterns for Shopee, momo and
PChome 24h. It reads the visible product summary locally when requested. Account,
activity, and checkout pages are outside automatic reading.

On these three retailers, **Neutralize this page** hides recognized promotional
blocks and urgency cues in the product area. Product data, selected options,
delivery information and purchase controls remain part of the original page.
This mode runs on-device by default. To also rewrite persuasive wording, save
an AI provider with remote consent in **AI settings**, then select the AI
checkbox on the current product before choosing **Neutralize this page**.
Only the readable title and available short description are sent to the saved
provider. If no applicable rewrite is returned, recognized promotional blocks
are still hidden locally. **Restore original page** restores any rewritten text
and hidden blocks so you can inspect offer wording in Promotion check.
**User Need** saves a budget amount and currency together. Choose TWD for a
Taiwan-dollar budget. If an item uses a different currency, the direct budget
result stays unknown and the price chart does not highlight a budget range. Saved
amounts created before currency selection keep their values. Choose their
currency in User Need before comparing them. Local matching checks explicitly listed
criteria and leaves missing or ambiguous details as unknown. In **AI settings**
you can opt in to automatic AI matching on the Taiwan sites for criteria that
need interpretation. It sends the product title, selected option, available
short description, and saved text criteria to your provider. Budget matching
stays on-device.

**Price Comparing** works on all supported retailers. On Shopee, momo and PChome
24h, it opens a temporary background tab on the retailer's public search path
and sends only a keyword derived from the product name to that retailer. The
original product page stays open. The added search-page content script reads
only rendered product names, listing links and single displayed prices when
comparison is requested. It returns up to 50 distinct listings, excludes the
original listing from a product-page comparison, and displays the price
distribution in TWD. Prices exclude separately applied coupons and shipping.
When a product-title search yields fewer than three comparable listings, the
panel can try a shorter product-type keyword and keeps the larger result set.
If the retailer blocks the background tab or the keyword is too specific,
open the official search from the panel and use **Price Comparing** again
from the retailer's search results.

**Analysis → Decision Replay** uses one local session for all supported retailers.
The Taiwan adapters record visible product visits and their duration, supported
product link clicks, selected option changes, and recognized cart or buy button
clicks within the product area. The timeline shows the retailer, available
option and listed TWD price. Visible promotion cues can accompany a product
record. Button clicks represent interactions with the product page. Orders,
checkout forms, account pages and hidden comparison tabs are outside recording.
Tracking parameters are dropped from stored Taiwan product links. The local
replay is available without AI. The separate **Analyze with Gemini** action
sends a replay summary only when Gemini and remote consent are configured.

**Amazon.com and eBay.com** support product-page neutralization and restore,
optional AI rewriting of available product text, local and optional AI Need
Match, same-site price comparison, Decision Replay, and Promotion check for
readable offer wording. Amazon and eBay have their own opt-in for automatic AI
Need Match. With a saved USD or TWD budget, use **換算後比對** if the product
lists the other currency. Each click reads a shared quote from the Dehype
website. No account or API key is needed. Dehype shows the Central Bank of
the Republic of China (Taiwan) closing-rate date and when Dehype last fetched
the published rate. The original price, budget, and calculation stay on the
device. If the lookup fails, budget matching remains unknown.
Search results in
different currencies are kept apart, and eBay comparisons use fixed-price
listings. Auction bids, shipping estimates, account and checkout pages stay
outside these comparisons. The eBay AI neutralization option can also read
short, public product wording in the item's official `itm.ebaydesc.com`
description frame, including formatted paragraphs, lists, and table cells.
It skips seller contact, purchase and shipping terms. When the listing has no
readable product description, Neutralize shows a separately labeled summary
from its visible item specifics. Restore removes that summary and restores
rewritten description text.

The public exchange-rate endpoint runs `backend/exchange-rate.mjs` as a Worker.
It serves the USD/TWD rate, source, market date, and the time the backend fetched
the data. It uses the [CBC open-data dataset](https://data.gov.tw/dataset/7232)
or official closing-rate table, with [Frankfurter](https://frankfurter.dev/)
as a labeled reference-rate fallback.
The Worker caches a successful fetch for 15 minutes. The extension fetches the
endpoint on each use and keeps shopping data on-device.
The additional content-script paths are product and search routes on the US
sites and the official eBay item-description frame. Product URLs in replay drop tracking parameters and search tabs run
only when comparison is requested. No separate retailer API permissions are
required.

### Run the demo

1. Install Node.js 22 (22.22.2 or later), run `npm ci` and `npm run build`.
2. In Chrome, open `chrome://extensions`, enable Developer mode, and use **Load
   unpacked** to load `dist/`. Open Dehype and select **Promotion check**.
3. Choose a bundled sample and press **Check promotion**. The tote has
   item-specific shipping evidence, the lamp coupon lists eligibility and a
   minimum order, and the mug samples compare missing evidence with displayed
   prices that imply the advertised 52% discount. Open the coupon eligibility
   wording sample to compare local checks with optional AI extraction.
4. For live pages, refresh a supported Temu product page, leave its original
   view visible, and select **Current Temu product page**. The extension reads
   the current DOM on each run.
5. To demonstrate AI-assisted classification, connect a provider in AI settings
   and opt in on the Promotion check screen before running a case. The provider
   receives only extracted offer phrases and numbered references. It labels
   offer types and quotes variant, minimum spend and customer restrictions.
   The extension rejects quotes absent from the original line and checks
   whether the wording supports the proposed field. A clear spending threshold
   mislabeled as a product variant is shown as minimum spend. An ambiguous
   quote can be shown with its condition type marked unclear.
   Local samples and checks work without credentials or a network connection.

If a live page fails to expose the offer, choose **Paste promotion text** and
paste each public offer and its terms as one line. The pasted text is analyzed
locally by default and identifies supplied wording without verifying its origin.
Each result includes **What to check next**, such as comparing the subtotal
for the relevant seller or confirming both prices belong to the same option.

Run `npm run build:reviewer` to generate a self-contained offline
`dist/reviewer.html` for reviewers. It opens directly in Chrome without an
extension or API key. Run `npm run evaluate:promotions` for the reproducible
local baseline on the eight labeled synthetic examples. The
[follow-up retail evaluation](docs/retail-promotion-followup.md) records the
classification regression and results for five additional public offers.

This tool reports the current page’s wording. It cannot see account-specific
eligibility, checkout totals, or historical prices. Sample pages are synthetic.
See the [Devpost checklist](docs/slay-hacks-submission.md) for the demo script.

## 問題與目標

如今的網購頁面充斥著促銷、倒數等煽動性文案，誘導消費者做出非理性的購買決策。現有解方多在抑制使用者的衝動，而我們旨在弱化網頁施加的暗示。

一款隨插即用的瀏覽器插件 -- Dehype 因此誕生。

Dehype 移除或弱化商品頁面中的煽動性資訊，保留原排版，重新聚焦於商品本身。並整合：價格比對、購買意圖提醒及選購過程中的行為紀錄。再透過 LLM 分析歷史行為與決策脈絡，協助使用者在做出決定前重新審視其合理性。

Dehype 不過度干涉，僅降低環境對決策的干擾，讓 AI 成為一個安靜的輔助者。

## 核心功能

Dehype 從四個面向優化使用者的選購流程：
- Neutralize：移除或弱化商品頁面中的煽動性資訊，保留原排版，重新聚焦於商品本身
- UserNeed：使用者輸入預算、需求與偏好，時刻提醒最初的購買意圖
- Price Comparing：一鍵搜尋相似商品，繪製價格長條圖，取得最高、最低、中位數
- Analysis：紀錄選購期間歷史行為，梳理決策脈絡，在做出決定前重新審視其合理性


## 系統架構

![Dehype Architecture](./img/architecture.png)

``` plaintext
Dehype/
├── AGENTS.md                               # 產品原則、MVP 範圍與架構規範
├── README.md                               # 專案現況、功能與開發方式
├── package.json                            # 建置、測試及檢查指令
├── extension/
│   ├── manifest.json                       # Chrome MV3 權限、入口與支援網域
│   ├── img/
│   │   └── Dehype.png
│   └── src/
│       ├── sidepanel/
│       │   ├── index.html                  # Side Panel 主畫面結構
│       │   ├── main.ts                     # 功能切換、狀態同步與主要互動
│       │   ├── sidepanel.css               # Side Panel 共用視覺設計
│       │   ├── decisionReplay.html         # Decision Replay 畫面
│       │   ├── decisionReplay.js           # Replay 資料載入與呈現
│       │   └── decisionReplay.css
│       ├── background/
│       │   ├── background.ts               # Service Worker 與訊息協調中心
│       │   ├── neutralizeWorkflow.ts       # Neutralize 分析流程
│       │   ├── needMatchWorkflow.ts        # UserNeed 比對流程
│       │   ├── aiProvider.ts               # OpenAI、Gemini、Claude 串接
│       │   ├── decisionReplayStorage.js    # Replay session 本機持久化
│       │   └── decisionReplayAnalysis.js   # Replay AI 分析
│       ├── content/
│       │   ├── index.ts                    # Temu 頁面操作與可逆式重建
│       │   └── decisionReplayRecorder.ts   # 瀏覽與商品互動事件紀錄
│       ├── adapters/
│       │   ├── productAdapter.ts           # 零售網站 Adapter 共用介面
│       │   ├── temuProductAdapter.ts       # Temu 商品資料與促銷元素擷取
│       │   └── temuSearchAdapter.ts        # Temu 搜尋結果與價格資料擷取
│       └── shared/
│           ├── productInfo.ts              # 正規化商品資料與訊息契約
│           ├── userNeed.ts                 # 使用者需求資料模型
│           ├── needMatch.ts                # 需求比對結果與狀態
│           ├── priceComparison.ts          # 價格統計邏輯
│           ├── decisionReplay.ts           # Replay domain model
│           ├── decisionTrace.ts            # 決策歷程與 Attention Share
│           ├── aiSettings.ts               # AI 設定、同意與權限管理
│           └── tabActions.ts               # Side Panel 對分頁的安全操作
├── tests/
│   └── ...                                 # Adapter 與核心流程測試
├── website/
│   └── ...                                 # Dehype 展示網站
└── ...
```

## 使用技術

| 類型 | 技術／服務 | 用途 |
| --- | --- | --- |
| AI 模型 | OpenAI、Google Gemini、Anthropic Claude（可選） | 商品文句中性化與需求契合分析 |
| 前端 | TypeScript、HTML/CSS、Chrome Extension Manifest V3 | 擴充功能介面、Temu 頁面重建與使用者操作 |
| 後端 | Chrome MV3 Service Worker、Vite、Node.js | 訊息路由、分析工作流程、打包與建置 |
| 資料儲存 | `chrome.storage.local` | 本機保存設定、需求、分析與決策回放資料 |
| 測試 | Vitest、JSDOM、ESLint、TypeScript | 單元測試、DOM 整合測試、型別與程式碼檢查 |

## 安裝與執行

### 1. 環境需求

- macOS、Windows 或 Linux
- Node.js 22（至少 `22.22.2`）
- npm
- Chrome 或其他支援 Manifest V3 的 Chromium 瀏覽器

### 2. 安裝依賴與驗證

```sh
git clone https://github.com/jiluenjang-web/Dehype-AI-OpenBuild.git
cd Dehype-AI-OpenBuild
npm ci
npm run lint
npm test
npm run typecheck
npm run build
```

`npm run build` 會執行型別檢查、Vite 打包與 extension manifest 驗證，並在 `dist/` 產生未封裝的 Chrome extension。

### 3. 載入 Chrome 擴充功能

1. 開啟 `chrome://extensions`。
2. 開啟右上角的 **Developer mode**。
3. 選擇 **Load unpacked**。
4. 指定專案產生的 `dist/` 資料夾。
5. 開啟 Temu 商品詳細頁（網址需符合 `-g-<id>.html` 形式），點擊工具列上的 Dehype 圖示開啟側邊欄，再選擇 **Neutralize** 或 **Promotion check**。

如需遠端 AI 分析，請在側邊欄的 **AI settings** 選擇供應商、輸入模型名稱和自己的 API key，閱讀資料傳送說明後再儲存設定。Promotion check 每次執行前另行徵求同意。Decision Replay 的遠端分析使用 Gemini。API key 以未加密的方式保存在本機 Chrome profile，請勿公開。

### 4. （選用）啟動展示網站

展示網站位於 `website/`，與 Chrome extension 的執行環境分開：

```sh
cd website
npm install
npm run dev
```

## 作品展示

- OpenBuild 試用頁：[Dehype2.0 Reviewer](https://dehype2-openbuild-demo.jiluen-jang.chatgpt.site/)
- OpenBuild 真實模型實錄：[Live Qwen Walkthrough](https://youtu.be/8PoRr2P4Q3k)
- 完整作品影片（沿用 SLAY HACKS 畫面）：[Full Demo](https://youtu.be/bW91XzIA8k0)
- 原版展示網站：[Dehype](https://ilsao.github.io/Dehype/)

## 限制與未來工作

目前已知限制：
- DOM 結構可能變更；adapter 已提供 selector fallback，但仍可能需要維護。
- AI 需要使用者自行提供 API key，且遠端分析結果受 provider 可用性、模型輸出與網路狀態影響；失敗時只能使用結構化清理或顯示錯誤。
- 價格比較以目前頁面中可抽取的商品資訊為限，若頁面中缺少價格、幣別或欄位的商品可能無法納入。
- `chrome.storage.local` 適合目前的本機資料量，尚未提供跨裝置同步或遠端帳號。
- Decision Replay 目前僅跑通資料流程及實現程式功能。最初目的是希望作為使用者購物所受影響之分析的統計依據，但因為沒有相關心理學理論或實驗支持所以不能作為有效的統計判斷。不過此功能或許可以當作相關研究的工具。
- 尚未提供正式 Chrome Web Store 發布流程、完整跨瀏覽器相容性測試與正式版使用者遙測。

後續發展方向：

- 完成可解釋的 Decision Delta 分數與理由展示，保持「事實、需求落差、估計」分層。
- 擴充 Temu adapter 的語系、變體、運費、配送、賣家與評論欄位測試。
- 完善 Decision Replay 的事件模型與不確定性表達，避免把相關性描述成個人因果證明。
- 在明確的隱私與同意邊界下，研究本機 Personalized Decision Defense；不以阻止結帳或替使用者做決定為目標。
- 補足鍵盤操作、錯誤恢復、service worker 重啟與完整手動流程的整合測試。

## 第三方服務、資料與素材

| 項目 | 來源／連結 | 授權或使用方式 |
| --- | --- | --- |
| Chrome Extensions API | [Chrome Extensions Documentation](https://developer.chrome.com/docs/extensions/) | Google 官方文件與瀏覽器平台 API；依 Chrome 平台條款使用 |
| OpenAI API | [OpenAI Platform](https://platform.openai.com/docs/) | 使用者自備 API key、同意後選用；依 OpenAI 條款與政策使用 |
| Google Gemini API | [Gemini API Documentation](https://ai.google.dev/gemini-api/docs) | 使用者自備 API key、同意後選用；依 Google API 條款使用 |
| Anthropic Claude API | [Claude API Documentation](https://docs.anthropic.com/en/api/getting-started) | 使用者自備 API key、同意後選用；依 Anthropic 條款使用 |
| React、Vite、TypeScript、Vitest、ESLint | 各專案官方網站與 npm 套件資訊 | 依各套件個別開源授權使用，詳見套件 metadata |
| `lucide-react` | [Lucide](https://lucide.dev/) | ISC License |
| Dehype 圖示 | `extension/img/Dehype.png` | 專案素材；未使用外部個人資料或生產環境頁面截圖 |

## 團隊成員

| 姓名 | 分工 |
| --- | --- |
| 羅晨恩 | 總工程師、CICD、產品需求、架構設計、使用者流程與整合規劃 |
| 鄭宇勛 | LLM API串接、Userneeds 與 Side Panel |
| 陳姝安 | 架構設計、網頁爬蟲、adapter、productComparision |
| 何家睿 | neutralizer、DecisionReplayer、Website |
| 章繼綸 | 產品需求、插件UI、Icon Design、文件與展示素材 |

## License

本專案採用 [MIT License](LICENSE)。完整授權條款請見儲存庫根目錄的 `LICENSE` 檔案。
