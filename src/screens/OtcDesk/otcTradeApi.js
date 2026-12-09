import { appOperation } from "../../appOperation";
import { CUSTOMER_TYPE } from "../../appOperation/types";

async function apiCall(run) {
  try {
    return await run();
  } catch (err) {
    if (err && typeof err === "object") return err;
    return { success: false, message: String(err || "Something went wrong") };
  }
}

/**
 * Customer OTC trade desk APIs (`v1/otc-trade/*`).
 * Mirrors web `OtcTradeApi` using AGCE `appOperation`.
 */
export const OtcTradeApi = {
  pairs: (category) =>
    apiCall(() =>
      appOperation.get(
        `otc-trade/pairs?category=${encodeURIComponent(category || "")}`,
        undefined,
        undefined,
        CUSTOMER_TYPE
      )
    ),

  balance: (asset) =>
    apiCall(() =>
      appOperation.get(
        `otc-trade/balance/${encodeURIComponent(asset)}`,
        undefined,
        undefined,
        CUSTOMER_TYPE
      )
    ),

  quote: (body) =>
    apiCall(() => appOperation.post("otc-trade/quotes", body, CUSTOMER_TYPE)),

  confirm: (quoteId, idempotencyKey) =>
    apiCall(() =>
      appOperation.post(
        `otc-trade/quotes/${encodeURIComponent(quoteId)}/confirm`,
        { idempotencyKey },
        CUSTOMER_TYPE,
        { "Idempotency-Key": String(idempotencyKey) }
      )
    ),

  chooseSettlement: (id, body) =>
    apiCall(() =>
      appOperation.post(
        `otc-trade/requests/${encodeURIComponent(id)}/settlement`,
        body || {},
        CUSTOMER_TYPE
      )
    ),

  chooseDd: (id, body) =>
    apiCall(() =>
      appOperation.post(
        `otc-trade/requests/${encodeURIComponent(id)}/due-diligence`,
        body || {},
        CUSTOMER_TYPE
      )
    ),

  requests: () =>
    apiCall(() =>
      appOperation.get("otc-trade/requests", undefined, undefined, CUSTOMER_TYPE)
    ),

  cancel: (id) =>
    apiCall(() =>
      appOperation.post(
        `otc-trade/requests/${encodeURIComponent(id)}/cancel`,
        {},
        CUSTOMER_TYPE
      )
    ),
};

export default OtcTradeApi;
