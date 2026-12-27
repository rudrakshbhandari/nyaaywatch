export function parseIndianNumber(value: string): number {
  const digits = value.match(/[\d,]+/)?.[0];
  if (!digits) {
    throw new Error(`Could not parse numeric value from "${value}".`);
  }

  return Number(digits.replaceAll(",", ""));
}

export function escapeLabelForRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
