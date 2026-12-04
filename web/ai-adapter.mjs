/**
 * Web AI boundary.
 *
 * The desktop app's local Sign in with ChatGPT implementation stays in the
 * desktop project. A remotely hosted web flow must only be added after the
 * website integration and plan-use permissions are approved. This adapter
 * deliberately has no OAuth, token, or API-key implementation yet.
 */
export const AI_UNAVAILABLE_MESSAGE =
  'AI features are temporarily unavailable while approved website authentication is being configured.';

export function aiStatus() {
  return {
    enabled: false,
    message: AI_UNAVAILABLE_MESSAGE,
    configuration: 'pending-approved-website-integration',
  };
}

export function unavailable(res) {
  return res.status(503).json({
    error: 'ai_unavailable',
    message: AI_UNAVAILABLE_MESSAGE,
  });
}
