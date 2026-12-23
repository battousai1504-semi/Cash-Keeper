// After someone leaves a banking or wallet app, an iOS Shortcuts automation calls /api/nudge and we may
// send a push asking whether anything needs recording. These rules keep it from becoming noise.
import type {PushMessage} from './push';

export const NUDGE_RECENT_MS = 10 * 60_000;    // something was recorded this recently: nothing to remind
export const NUDGE_COOLDOWN_MS = 30 * 60_000;  // at most one reminder per half hour
export const NUDGES_PER_DAY = 6;

export type NudgeDecision = 'send' | 'off' | 'night' | 'recent-activity' | 'cooldown';

export function nudgeDecision(input: {enabled: boolean; hour: number; now: number; lastActivity: number | null; lastNudge: number | null}): NudgeDecision {
  if (!input.enabled) return 'off';
  if (input.hour < 7 || input.hour >= 23) return 'night';
  if (input.lastActivity && input.now - input.lastActivity < NUDGE_RECENT_MS) return 'recent-activity';
  if (input.lastNudge && input.now - input.lastNudge < NUDGE_COOLDOWN_MS) return 'cooldown';
  return 'send';
}

export const NUDGE_SILENT_MS = 7 * 86400_000;

/** The automation was set up but stopped calling: usually it still carries an old link. */
export function nudgeSilent(input: {enabled: boolean; calledAt: number | null; linkAt: number | null; now: number}): boolean {
  const since = Math.max(input.calledAt ?? 0, input.linkAt ?? 0);
  return input.enabled && since > 0 && input.now - since > NUDGE_SILENT_MS;
}

export function nudgeMessage(lang: string): PushMessage {
  return lang === 'en'
    ? {title: 'Just made a payment?', body: 'Anything to write down? Tap to record it now.', url: '/?add=1', tag: 'nudge'}
    : {title: 'Vừa giao dịch xong?', body: 'Bạn có quên ghi lại khoản nào không? Chạm để ghi ngay.', url: '/?add=1', tag: 'nudge'};
}
