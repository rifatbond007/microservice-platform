/** Rounds to cents, matching the Decimal(12,2) columns. */
export const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
