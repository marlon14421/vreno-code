/**
 * Reads a color of the current design as plain hex, for the terminal and the editor, which
 * cannot use CSS variables.
 */

let context: CanvasRenderingContext2D | null = null

export function cssColor(value: string, behind = "--background") {
  context ??= document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true })
  if (!context) return "#808080"
  const styles = getComputedStyle(document.documentElement)
  const resolve = (color: string) =>
    color.startsWith("--") ? styles.getPropertyValue(color).trim() : color
  context.clearRect(0, 0, 1, 1)
  for (const color of [behind, value]) {
    context.fillStyle = resolve(color)
    context.fillRect(0, 0, 1, 1)
  }
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
  return `#${[red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("")}`
}
