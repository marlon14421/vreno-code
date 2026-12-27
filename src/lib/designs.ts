/**
 * Color designs of the app. The colors of each one are in `src/designs.css`, with a light
 * and a dark version.
 */

export const DESIGNS = [
  { id: "standard", name: "Standard" },
  { id: "winter", name: "Winter", event: true },
  { id: "blossom", name: "Blossom" },
  { id: "summer", name: "Summer" },
  { id: "autumn", name: "Autumn" },
  { id: "forest", name: "Forest" },
  { id: "ocean", name: "Ocean" },
  { id: "lavender", name: "Lavender" },
  { id: "mocha", name: "Mocha" },
] as const

export type Design = (typeof DESIGNS)[number]["id"]

export function toDesign(value: string | null): Design {
  return DESIGNS.find(({ id }) => id === value)?.id ?? "standard"
}
