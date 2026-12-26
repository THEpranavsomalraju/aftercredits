import "server-only";

// The record of what admins did.
//
// IT IS NOT KEPT IN THE DATABASE YET. There is no table for it, so each action is one line in the server's log,
// which the host keeps for a limited time. Every admin write goes through recordAdminAction, so the table can
// be added in one place when it exists.

export type AdminAction =
  | { action: "remove-review"; review: string }
  | { action: "remove-picture"; person: string }
  | { action: "close-report"; report: string; outcome: string }
  | { action: "run-review-checks"; checked: number; notChecked: number; skipped: number; atCap: boolean }
  | { action: "rule-on-appeal"; review: string; ruling: string };

/**
 * Writes down one thing an admin did, after it was saved: who, what, which row, and when. Ids only. Never the
 * words of a review or of a report's reason.
 */
export function recordAdminAction(adminId: string, action: AdminAction): void {
  console.info("Admin action:", JSON.stringify({ at: new Date().toISOString(), admin: adminId, ...action }));
}
