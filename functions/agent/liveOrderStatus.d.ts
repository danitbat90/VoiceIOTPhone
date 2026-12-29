export const ORDER_STATUS_TOOL: "get_submitted_order_status";
export const LIVE_STATUS_QUESTIONS: Record<string, string>;
export function mayAskOrderStatus(value: string): boolean;
export function liveStatusQuestion(guestText: string, language: string): string;
export function liveStatusRoute(guestText: string, language: string): string | null;
export function liveStatusClaim(reply: string, allowed?: { sent?: boolean; removed?: boolean }): boolean;
export function liveStatusUnavailable(language: string): string;
