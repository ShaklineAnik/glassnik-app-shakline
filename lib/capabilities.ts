// A capability counts only when all three hold (backend rule):
//  - the user's grant is ACTIVE
//  - it has no expiry date, or the expiry date is in the future
//  - the capability itself is switched on (capability.isActive)
export function isCapabilityUsable(c: any, now: Date = new Date()): boolean {
  if (!c || c.status !== 'ACTIVE') return false;
  if (c.expiresAt != null) {
    const expires = new Date(c.expiresAt);
    if (Number.isNaN(expires.getTime()) || expires <= now) return false;
  }
  return c.capability?.isActive === true;
}

export function hasCapability(capabilities: any[] | undefined | null, name: string): boolean {
  return (capabilities ?? []).some(
    (c: any) => c?.capability?.name === name && isCapabilityUsable(c),
  );
}
