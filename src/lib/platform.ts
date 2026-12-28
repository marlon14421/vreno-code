/**
 * Platform checks used for shortcuts and window controls.
 */

export const isWindows = navigator.userAgent.includes("Windows")
export const isMac = navigator.userAgent.includes("Mac OS X")
export const isLinux = !isWindows && !isMac && navigator.userAgent.includes("Linux")
