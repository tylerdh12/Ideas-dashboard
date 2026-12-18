import { z } from "zod";

/**
 * Alert thresholds the team asked to tune (Oct 13, Oct 27, Dec 1). Admins change them on
 * Admin > Alert rules; these defaults apply until they do.
 */
export const AlertRules = z.object({
  /** Days a deal may sit in a stage without any change before it is flagged. New is included. */
  stageIdleDays: z.object({
    NEW: z.number().int().min(1).max(365),
    UNDER_REVIEW: z.number().int().min(1).max(365),
    STRATEGY: z.number().int().min(1).max(365),
    PURSUING: z.number().int().min(1).max(365),
    BID_PREP: z.number().int().min(1).max(365),
  }),
  /** Remind when sales hasn't acknowledged this many days after it was sent to them */
  ackReminderDays: z.number().int().min(1).max(90),
  /** Flag a deal with no bid/no-bid decision this many days after its due date */
  undecidedPastDueDays: z.number().int().min(1).max(365),
  /** Chase the contracting officer this many days after submission with no award */
  submittedFollowUpDays: z.number().int().min(1).max(365),
  /** Warn this many days before an internal due date or legal review date */
  internalDateWarnDays: z.number().int().min(0).max(60),
});
export type AlertRules = z.infer<typeof AlertRules>;

export const DEFAULT_ALERT_RULES: AlertRules = {
  stageIdleDays: { NEW: 5, UNDER_REVIEW: 10, STRATEGY: 14, PURSUING: 21, BID_PREP: 14 },
  ackReminderDays: 3,
  undecidedPastDueDays: 60,
  submittedFollowUpDays: 30,
  internalDateWarnDays: 3,
};

