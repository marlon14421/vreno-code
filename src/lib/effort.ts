/**
 * Colors for effort levels. The levels themselves always come from the selected model.
 */

const HUES: Record<string, number> = {
  minimal: 170,
  low: 155,
  medium: 215,
  high: 260,
  xhigh: 300,
  max: 25,
  ultra: 350,
  persistent: 75,
}

const NEUTRAL = new Set(["none", "default", "auto"])

export function effortColor(effort: string, position = 0) {
  if (NEUTRAL.has(effort)) return "var(--muted-foreground)"
  const hue = HUES[effort] ?? 155 + position * 200
  return `oklch(var(--effort-lightness) 0.17 ${Math.round(hue % 360)})`
}

export function effortGradient(efforts: string[]) {
  const colors = efforts.map((effort, index) =>
    effortColor(effort, index / Math.max(1, efforts.length - 1))
  )
  return `linear-gradient(in oklab to right, ${colors.join(", ")})`
}
