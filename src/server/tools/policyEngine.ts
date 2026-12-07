import type { AutonomyTier } from '../../shared/types.ts';

export interface PolicyInput {
  toolTier: AutonomyTier;
  agentMaxTier: AutonomyTier;
  channel: string;
  killSwitchActive: boolean;
}

export interface PolicyDecision {
  action: 'allow' | 'require_approval' | 'block';
  reason: string;
  requiresOutOfBandConfirm: boolean;
  requiresConfirmCode: boolean;
}

/**
 * Evaluates whether a tool execution may run automatically, requires human
 * approval (and optional secondary confirmation), or is blocked outright.
 *
 * Multimodal Anti-Spoofing Guard: Tier 2 and Tier 3 actions NEVER auto-execute
 * regardless of agentMaxTier or channel (voice/camera/chat), always requiring
 * an explicit out-of-band confirmation factor.
 */
export function evaluatePolicy(input: PolicyInput): PolicyDecision {
  if (input.killSwitchActive) {
    return {
      action: 'block',
      reason: 'kill_switch_active',
      requiresOutOfBandConfirm: false,
      requiresConfirmCode: false,
    };
  }
  if (input.toolTier === 3) {
    return {
      action: 'require_approval',
      reason: 'tier3_critical_hitl',
      requiresOutOfBandConfirm: true,
      requiresConfirmCode: true,
    };
  }
  if (input.toolTier === 2) {
    return {
      action: 'require_approval',
      reason: 'tier2_external_confirm',
      requiresOutOfBandConfirm: true,
      requiresConfirmCode: false,
    };
  }
  if (input.toolTier > input.agentMaxTier) {
    return {
      action: 'require_approval',
      reason: 'exceeds_agent_tier',
      requiresOutOfBandConfirm: true,
      requiresConfirmCode: false,
    };
  }
  if (input.toolTier === 1) {
    return {
      action: 'allow',
      reason: 'tier1_reversible_allowed',
      requiresOutOfBandConfirm: false,
      requiresConfirmCode: false,
    };
  }
  return {
    action: 'allow',
    reason: 'tier0_readonly_allowed',
    requiresOutOfBandConfirm: false,
    requiresConfirmCode: false,
  };
}
