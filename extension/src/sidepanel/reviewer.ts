import { bindPromotionAudit } from "./promotionAudit.js";

bindPromotionAudit();
document.querySelector("#audit-source")?.dispatchEvent(new Event("change"));
