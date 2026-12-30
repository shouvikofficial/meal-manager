import * as webpush from "web-push";
import type {
  PushPayload, PushSendResult, PushSubscriptionRecord,
} from "./core";

/**
 * Web Push sending — server only (never import from client code, so
 * the web-push package stays out of the browser bundle).
 *
 * Used for ONE thing: the manual due reminder. A flatmate who is
 * owed money taps Remind; the debtor's devices get one push.
 * Nothing is sent automatically.
 *
 * Needs VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT in the
 * server environment. Without them the feature is simply unavailable
 * (pushConfigured() is false, no Remind buttons) and nothing crashes.
 */

export function pushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY &&
    process.env.VAPID_SUBJECT,
  );
}

export function vapidPublicKey(): string | null {
  return pushConfigured() ? (process.env.VAPID_PUBLIC_KEY as string) : null;
}

/**
 * Send one payload to every subscription. Returns how many devices
 * accepted it and which endpoints are dead (404/410) so the caller
 * can prune them. One dead device never blocks the others.
 */
export async function sendPushNotifications(
  subscriptions: PushSubscriptionRecord[], payload: PushPayload,
): Promise<PushSendResult> {
  if (!pushConfigured() || subscriptions.length === 0)
    return { sent: 0, goneEndpoints: [] };
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT as string,
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  );
  const body = JSON.stringify(payload);
  let sent = 0;
  const goneEndpoints: string[] = [];
  await Promise.all(subscriptions.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: sub.keys },
        body,
        // A reminder is stale after an hour (the rate limit window).
        { TTL: 3600, urgency: "normal" },
      );
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) goneEndpoints.push(sub.endpoint);
      else console.error("push send failed", status ?? e);
    }
  }));
  return { sent, goneEndpoints };
}
