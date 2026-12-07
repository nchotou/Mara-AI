import type { KillSwitchStatus } from '../../shared/types.ts';
import type { AuditLog } from './auditLog.ts';

export const SPOKEN_KILL_PATTERN = /\b(emergency stop|kill switch|abort all agents|stop all agents)\b/i;

export function isSpokenKillCommand(text: string): boolean {
  return SPOKEN_KILL_PATTERN.test(text);
}

export interface KillSwitch {
  status(ownerId: string): KillSwitchStatus;
  isActive(ownerId: string): boolean;
  trackTask(ownerId: string, controller: AbortController): () => void;
  trigger(ownerId: string, reason: string): KillSwitchStatus;
  reset(ownerId: string): KillSwitchStatus;
}

export function createKillSwitch(auditLog: AuditLog, now: () => number = Date.now): KillSwitch {
  const states = new Map<string, KillSwitchStatus>();
  const running = new Map<string, Set<AbortController>>();

  const status = (ownerId: string): KillSwitchStatus =>
    states.get(ownerId) ?? { active: false, triggeredAt: null, reason: null, abortedCount: 0 };

  return {
    status,

    isActive(ownerId) {
      return status(ownerId).active;
    },

    trackTask(ownerId, controller) {
      let set = running.get(ownerId);
      if (!set) {
        set = new Set();
        running.set(ownerId, set);
      }
      set.add(controller);
      return () => {
        set?.delete(controller);
      };
    },

    trigger(ownerId, reason) {
      const controllers = running.get(ownerId);
      if (controllers) {
        for (const controller of controllers) {
          controller.abort();
        }
        controllers.clear();
      }
      const abortedCount = auditLog.abortPendingAndRunning(ownerId, `kill_switch:${reason}`);
      const next: KillSwitchStatus = {
        active: true,
        triggeredAt: now(),
        reason,
        abortedCount,
      };
      states.set(ownerId, next);
      return next;
    },

    reset(ownerId) {
      const next: KillSwitchStatus = {
        active: false,
        triggeredAt: null,
        reason: null,
        abortedCount: 0,
      };
      states.set(ownerId, next);
      return next;
    },
  };
}
