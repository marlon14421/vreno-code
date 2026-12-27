/**
 * Effects of the winter design: snow that falls in changing wind and a landscape behind the
 * interface. The animation has its own switch in the settings, which is why the general
 * motion setting of the system is not used here.
 */

import { useEffect, useRef } from "react"

const AREA_PER_FLAKE = 7_000
const MAX_FLAKES = 260
const WIND = 26
const CRYSTAL_SHARE = 0.09
const FRAME_MS = 1000 / 40

interface Flake {
  x: number
  y: number
  size: number
  speed: number
  sway: number
  phase: number
  alpha: number
  isCrystal: boolean
}

function createFlake(width: number, height: number): Flake {
  const depth = Math.random()
  const isCrystal = Math.random() < CRYSTAL_SHARE
  return {
    x: Math.random() * width,
    y: Math.random() * height,
    size: isCrystal ? 4 + depth * 4 : 0.8 + depth * 2,
    speed: 26 + depth * 62,
    sway: 5 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
    alpha: isCrystal ? 0.3 + depth * 0.25 : 0.3 + depth * 0.5,
    isCrystal,
  }
}

function drawCrystal(
  context: CanvasRenderingContext2D,
  size: number,
  angle: number
) {
  context.rotate(angle)
  context.beginPath()
  for (let arm = 0; arm < 6; arm++) {
    context.rotate(Math.PI / 3)
    context.moveTo(0, 0)
    context.lineTo(0, -size)
    for (const side of [-1, 1]) {
      context.moveTo(0, -size * 0.55)
      context.lineTo(side * size * 0.28, -size * 0.82)
    }
  }
  context.stroke()
}

function windAt(time: number) {
  const seconds = time / 1000
  const breeze = Math.sin(seconds / 7) * 0.6 + Math.sin(seconds / 3.1) * 0.25
  const gust = Math.max(0, Math.sin(seconds / 11)) ** 6 * 3
  return (breeze + gust) * WIND
}

function snow(canvas: HTMLCanvasElement, isMoving: boolean) {
  const context = canvas.getContext("2d")
  if (!context) return () => {}
  let flakes: Flake[] = []
  let frame = 0
  let last = 0

  const draw = (time: number, seconds: number) => {
    const { clientWidth: width, clientHeight: height } = canvas
    const color = getComputedStyle(canvas).color
    context.clearRect(0, 0, width, height)
    context.fillStyle = color
    context.strokeStyle = color
    const wind = windAt(time)
    for (const flake of flakes) {
      flake.y += flake.speed * seconds
      flake.x += ((wind * flake.speed) / 60) * seconds
      if (flake.x > width + 30) flake.x = -30
      else if (flake.x < -30) flake.x = width + 30
      if (flake.y > height + 10) {
        flake.y = -10
        flake.x = Math.random() * width
      }
      const wave = time / 2400 + flake.phase
      context.save()
      context.globalAlpha = flake.alpha
      context.translate(flake.x + Math.sin(wave) * flake.sway, flake.y)
      if (flake.isCrystal) {
        drawCrystal(context, flake.size, wave / 3)
      } else {
        context.beginPath()
        context.arc(0, 0, flake.size, 0, Math.PI * 2)
        context.fill()
      }
      context.restore()
    }
  }

  const run = (time: number) => {
    frame = requestAnimationFrame(run)
    const passed = time - last
    if (passed < FRAME_MS) return
    last = time
    draw(time, Math.min(passed, 100) / 1000)
  }

  const start = () => {
    cancelAnimationFrame(frame)
    if (isMoving) frame = requestAnimationFrame(run)
    else draw(0, 0)
  }

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas
    const ratio = Math.min(window.devicePixelRatio, 2)
    canvas.width = width * ratio
    canvas.height = height * ratio
    context.scale(ratio, ratio)
    const count = Math.min(MAX_FLAKES, (width * height) / AREA_PER_FLAKE)
    flakes = Array.from({ length: Math.round(count) }, () =>
      createFlake(width, height)
    )
    start()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  }
}

const FIRS = [
  [70, 176, 1],
  [112, 184, 0.7],
  [330, 170, 0.8],
  [365, 166, 1.15],
  [404, 172, 0.75],
  [760, 180, 0.9],
  [1010, 164, 1.2],
  [1056, 168, 0.8],
  [1290, 176, 1],
  [1330, 180, 0.7],
]

export function WinterScene({ isMoving }: { isMoving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(
    () => (canvas.current ? snow(canvas.current, isMoving) : undefined),
    [isMoving]
  )
  return (
    <div
      aria-hidden="true"
      data-slot="winter-scene"
      className="pointer-events-none fixed inset-0 -z-10"
    >
      <svg
        viewBox="0 0 1440 260"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-x-0 bottom-0 h-64 w-full"
      >
        <path
          className="fill-(--winter-far)"
          d="M0 120 190 40l130 74 150-92 210 118 170-78 190 84 180-96 220 90v120H0z"
        />
        <path
          className="fill-(--winter-middle)"
          d="M0 172c160-52 300-30 440 2s300-14 470-20 320 44 530-6v112H0z"
        />
        <g className="fill-(--winter-fir)">
          {FIRS.map(([x, y, scale]) => (
            <g key={x} transform={`translate(${x} ${y}) scale(${scale})`}>
              <path
                className="winter-fir"
                style={{ animationDelay: `${-x / 90}s` }}
                d="M0-52 13-32H7l13 18h-9L25 6H4v10h-8V6h-21l14-20h-9l13-18h-6z"
              />
            </g>
          ))}
        </g>
        <path
          className="fill-(--winter-near)"
          d="M0 206c220-44 420 8 640 6s460-54 800-12v60H0z"
        />
      </svg>
      <canvas
        ref={canvas}
        className="absolute inset-0 size-full text-(--snow)"
      />
    </div>
  )
}
