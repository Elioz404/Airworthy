// Ship policy (SPEC 8.5): labels and components that cannot ship as a known issue.
// Comparison is case-insensitive and ignores surrounding spaces.
const norm = (s) => String(s).trim().toLowerCase();

/**
 * @param {{labels?: string[], components?: string[]}} issue
 * @param {{labels: string[], components: string[]}} policy
 * @returns {{blocked: false} | {blocked: true, by: "label"|"component", value: string}}
 */
export function isBlockedByPolicy(issue, policy) {
  const checks = [
    ["label", issue.labels, policy.labels],
    ["component", issue.components, policy.components],
  ];
  for (const [by, values, rules] of checks) {
    const blocked = new Set((rules ?? []).map(norm));
    const hit = (values ?? []).find((v) => blocked.has(norm(v)));
    if (hit !== undefined) return { blocked: true, by, value: hit };
  }
  return { blocked: false };
}
