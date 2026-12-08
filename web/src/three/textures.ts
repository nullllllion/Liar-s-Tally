// Every texture is painted on a canvas at load time: no image downloads, tiny bundle, sharp at any DPR.
import * as THREE from "three"
import { mulberry32 } from "./rng.ts"

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void
const cache = new Map<string, THREE.CanvasTexture>()

function paint(key: string, w: number, h: number, draw: Draw, repeat?: [number, number]) {
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement("canvas")
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext("2d")!, w, h)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.repeat.set(repeat[0], repeat[1])
  }
  cache.set(key, tex)
  return tex
}

export const feltTexture = () =>
  paint("felt", 1024, 1024, (g, w, h) => {
    const base = g.createRadialGradient(w / 2, h / 2, w * 0.05, w / 2, h / 2, w * 0.5)
    base.addColorStop(0, "#22684f")
    base.addColorStop(1, "#164634")
    g.fillStyle = base
    g.fillRect(0, 0, w, h)
    const r = mulberry32(7)
    for (let i = 0; i < 90000; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${0.04 + r() * 0.07})` : `rgba(255,255,255,${0.015 + r() * 0.03})`
      g.fillRect(r() * w, r() * h, 1.4, 1.4)
    }
    // The painted ring where the bid sits, like the betting line on a casino table.
    g.strokeStyle = "rgba(242, 214, 150, 0.22)"
    g.lineWidth = 5
    g.beginPath()
    g.arc(w / 2, h / 2, w * 0.16, 0, Math.PI * 2)
    g.stroke()
    g.lineWidth = 2
    g.beginPath()
    g.arc(w / 2, h / 2, w * 0.17, 0, Math.PI * 2)
    g.stroke()
  })

export const woodTexture = () =>
  paint(
    "wood",
    512,
    128,
    (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, "#74401f")
      grad.addColorStop(1, "#4b2611")
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      const r = mulberry32(3)
      for (let i = 0; i < 80; i++) {
        g.strokeStyle = `rgba(28, 12, 3, ${0.1 + r() * 0.22})`
        g.lineWidth = 0.6 + r() * 1.8
        g.beginPath()
        const y = r() * h
        const amp = 1 + r() * 4
        g.moveTo(0, y)
        for (let x = 0; x <= w; x += 12) g.lineTo(x, y + Math.sin(x * 0.018 + i) * amp)
        g.stroke()
      }
    },
    [6, 1],
  )

export const floorTexture = () =>
  paint(
    "floor",
    512,
    512,
    (g, w, h) => {
      const r = mulberry32(11)
      const rows = 8
      const ph = h / rows
      for (let i = 0; i < rows; i++) {
        let x = -r() * 140
        while (x < w) {
          const len = 130 + r() * 170
          const s = 34 + r() * 26
          g.fillStyle = `rgb(${s + 40}, ${s + 20}, ${s + 4})`
          g.fillRect(x, i * ph, len, ph)
          for (let k = 0; k < 7; k++) {
            g.strokeStyle = `rgba(0,0,0,${0.06 + r() * 0.1})`
            g.beginPath()
            const yy = i * ph + r() * ph
            g.moveTo(x, yy)
            g.lineTo(x + len, yy + (r() - 0.5) * 5)
            g.stroke()
          }
          g.fillStyle = "rgba(0,0,0,0.55)"
          g.fillRect(x, i * ph, 2, ph)
          x += len
        }
        g.fillStyle = "rgba(0,0,0,0.6)"
        g.fillRect(0, i * ph, w, 2)
      }
    },
    [7, 7],
  )

export const wallTexture = () =>
  paint(
    "wall",
    256,
    256,
    (g, w, h) => {
      g.fillStyle = "#1a2823"
      g.fillRect(0, 0, w, h)
      for (let x = 0; x < w; x += 32) {
        g.fillStyle = "rgba(255,255,255,0.025)"
        g.fillRect(x, 0, 14, h)
      }
      g.fillStyle = "rgba(214, 170, 90, 0.10)"
      for (let y = 16; y < h; y += 64) {
        for (let x = 16; x < w; x += 64) {
          g.beginPath()
          g.arc(x + (y % 128 === 16 ? 0 : 32), y, 5, 0, Math.PI * 2)
          g.fill()
        }
      }
    },
    [16, 3],
  )

// Pip layout on a 100x100 face, same as the 2D dice in the UI.
const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[27, 27], [73, 73]],
  3: [[27, 27], [50, 50], [73, 73]],
  4: [[27, 27], [73, 27], [27, 73], [73, 73]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[27, 25], [73, 25], [27, 50], [73, 50], [27, 75], [73, 75]],
}

function dieFace(g: CanvasRenderingContext2D, x: number, y: number, s: number, face: number | "?") {
  g.fillStyle = "#f6f1e3"
  g.fillRect(x, y, s, s)
  const shade = g.createRadialGradient(x + s / 2, y + s / 2, s * 0.2, x + s / 2, y + s / 2, s * 0.75)
  shade.addColorStop(0, "rgba(0,0,0,0)")
  shade.addColorStop(1, "rgba(120,100,60,0.18)")
  g.fillStyle = shade
  g.fillRect(x, y, s, s)
  if (face === "?") {
    g.fillStyle = "#6b5d45"
    g.font = `bold ${s * 0.6}px ui-sans-serif, system-ui, sans-serif`
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText("?", x + s / 2, y + s / 2 + s * 0.04)
    return
  }
  for (const [px, py] of PIPS[face]) {
    g.fillStyle = face === 1 ? "#b8261b" : "#1b1f1c"
    g.beginPath()
    g.arc(x + (px / 100) * s, y + (py / 100) * s, s * (face === 1 ? 0.12 : 0.085), 0, Math.PI * 2)
    g.fill()
  }
}

/** 3 x 2 atlas: faces 1-3 on the top row, 4-6 on the bottom row. One texture, one material, one draw per die. */
export const diceAtlas = () =>
  paint("dice-atlas", 768, 512, (g) => {
    for (let f = 1; f <= 6; f++) dieFace(g, ((f - 1) % 3) * 256, Math.floor((f - 1) / 3) * 256, 256, f)
  })

export const unknownDie = () => paint("dice-unknown", 256, 256, (g) => dieFace(g, 0, 0, 256, "?"))

export const neonTexture = (text: string) =>
  paint(`neon-${text}`, 1024, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.font = "900 128px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    g.textAlign = "center"
    g.textBaseline = "middle"
    for (const [blur, color] of [[48, "#ff3d8f"], [22, "#ff69b0"], [8, "#ffc2df"]] as const) {
      g.shadowBlur = blur
      g.shadowColor = color
      g.fillStyle = color
      g.fillText(text, w / 2, h / 2)
    }
    g.shadowBlur = 0
    g.fillStyle = "#fff2f8"
    g.fillText(text, w / 2, h / 2)
  })

export const dartboardTexture = () =>
  paint("dartboard", 512, 512, (g, w) => {
    const c = w / 2
    g.fillStyle = "#151515"
    g.beginPath()
    g.arc(c, c, c, 0, Math.PI * 2)
    g.fill()
    for (let i = 0; i < 20; i++) {
      const a0 = (i / 20) * Math.PI * 2 - Math.PI / 20
      const a1 = a0 + (Math.PI * 2) / 20
      for (const [r0, r1, odd, even] of [
        [0.1, 0.58, "#f2e7c9", "#1c1c1c"],
        [0.58, 0.64, "#2f8f4e", "#c0392b"],
        [0.64, 0.88, "#f2e7c9", "#1c1c1c"],
        [0.88, 0.94, "#2f8f4e", "#c0392b"],
      ] as const) {
        g.fillStyle = i % 2 ? odd : even
        g.beginPath()
        g.arc(c, c, c * r1, a0, a1)
        g.arc(c, c, c * r0, a1, a0, true)
        g.fill()
      }
    }
    g.fillStyle = "#2f8f4e"
    g.beginPath()
    g.arc(c, c, c * 0.1, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = "#c0392b"
    g.beginPath()
    g.arc(c, c, c * 0.045, 0, Math.PI * 2)
    g.fill()
  })
