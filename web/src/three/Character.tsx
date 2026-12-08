// A seated player built from primitives. Shared geometries, per-look materials, and all motion done in
// useFrame on refs, so animating characters never re-renders React.
import { useEffect, useMemo, useRef } from "react"
import { useFrame } from "@react-three/fiber"
import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import type { Look } from "./avatar.ts"
import { woodTexture } from "./textures.ts"

export type Mood = "idle" | "think" | "happy" | "sad" | "shock" | "out" | "win"

const G = {
  head: new THREE.SphereGeometry(0.17, 32, 24),
  ear: new THREE.SphereGeometry(0.034, 12, 10),
  nose: new THREE.SphereGeometry(0.022, 12, 10),
  eyeWhite: new THREE.SphereGeometry(0.03, 16, 12),
  pupil: new THREE.SphereGeometry(0.016, 12, 10),
  brow: new THREE.BoxGeometry(0.07, 0.013, 0.014),
  arcMouth: new THREE.TorusGeometry(0.042, 0.008, 8, 24, Math.PI),
  oMouth: new THREE.TorusGeometry(0.02, 0.008, 8, 20),
  flatMouth: new THREE.BoxGeometry(0.07, 0.012, 0.01),
  neck: new THREE.CylinderGeometry(0.06, 0.07, 0.12, 16),
  torso: new THREE.CapsuleGeometry(0.2, 0.3, 8, 20),
  arm: new THREE.CapsuleGeometry(0.055, 0.34, 6, 12),
  hand: new THREE.SphereGeometry(0.055, 14, 12),
  hairCap: new THREE.SphereGeometry(0.179, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.5),
  hairBack: new THREE.CapsuleGeometry(0.15, 0.2, 6, 16),
  bun: new THREE.SphereGeometry(0.07, 16, 12),
  curl: new THREE.SphereGeometry(0.06, 12, 10),
  mohawk: new THREE.BoxGeometry(0.045, 0.1, 0.3),
  lens: new THREE.TorusGeometry(0.04, 0.007, 8, 20),
  bridge: new THREE.BoxGeometry(0.035, 0.008, 0.008),
  capTop: new THREE.SphereGeometry(0.184, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
  brim: new THREE.CylinderGeometry(0.12, 0.12, 0.014, 24, 1, false, 0, Math.PI),
  band: new THREE.TorusGeometry(0.19, 0.015, 8, 24, Math.PI),
  earCup: new THREE.CylinderGeometry(0.055, 0.055, 0.045, 16),
  chairSeat: new THREE.BoxGeometry(0.52, 0.06, 0.5),
  chairBack: new THREE.BoxGeometry(0.52, 0.62, 0.06),
  chairLeg: new THREE.CylinderGeometry(0.022, 0.022, 0.46, 8),
  rTorso: new RoundedBoxGeometry(0.42, 0.46, 0.3, 4, 0.06),
  rHead: new RoundedBoxGeometry(0.34, 0.27, 0.27, 4, 0.06),
  rVisor: new RoundedBoxGeometry(0.28, 0.13, 0.02, 2, 0.01),
  rEye: new THREE.BoxGeometry(0.06, 0.045, 0.012),
  rAntenna: new THREE.CylinderGeometry(0.008, 0.008, 0.12, 8),
  rBulb: new THREE.SphereGeometry(0.026, 12, 10),
  rArm: new THREE.CylinderGeometry(0.04, 0.035, 0.36, 12),
}

const M = {
  white: new THREE.MeshStandardMaterial({ color: "#f8f8f4", roughness: 0.3 }),
  dark: new THREE.MeshStandardMaterial({ color: "#151515", roughness: 0.4 }),
  mouth: new THREE.MeshStandardMaterial({ color: "#5a2321", roughness: 0.6 }),
  visor: new THREE.MeshStandardMaterial({ color: "#0b0f14", roughness: 0.15, metalness: 0.5 }),
  frame: new THREE.MeshStandardMaterial({ color: "#222", roughness: 0.3, metalness: 0.6 }),
  get chair() {
    const m = new THREE.MeshStandardMaterial({ map: woodTexture(), color: "#a87a55", roughness: 0.7 })
    Object.defineProperty(M, "chair", { value: m })
    return m
  },
}

// Arms rest on the table: from the shoulder down and forward to the table edge.
const ARM_PITCH = Math.atan2(0.42, 0.26)

export function Chair() {
  return (
    <group>
      <mesh geometry={G.chairSeat} material={M.chair} position={[0, 0.46, 0.08]} receiveShadow />
      <mesh geometry={G.chairBack} material={M.chair} position={[0, 0.8, 0.32]} castShadow />
      {[[-0.22, -0.14], [0.22, -0.14], [-0.22, 0.3], [0.22, 0.3]].map(([x, z], i) => (
        <mesh key={i} geometry={G.chairLeg} material={M.chair} position={[x, 0.23, z]} />
      ))}
    </group>
  )
}

type Props = { look: Look; mood: Mood; active: boolean; gaze: number; calm: boolean }

export function Character({ look, mood, active, gaze, calm }: Props) {
  const body = useRef<THREE.Group>(null!)
  const head = useRef<THREE.Group>(null!)
  const armL = useRef<THREE.Group>(null!)
  const armR = useRef<THREE.Group>(null!)
  const eyes = useRef<THREE.Group>(null!)
  const since = useRef({ mood, t: -1 })
  const phase = useMemo(() => Math.random() * 10, [])

  const mats = useMemo(
    () => ({
      skin: new THREE.MeshStandardMaterial({ color: look.skin, roughness: 0.62 }),
      hair: new THREE.MeshStandardMaterial({ color: look.hair, roughness: 0.85 }),
      shirt: new THREE.MeshStandardMaterial({ color: look.shirt, roughness: 0.8 }),
      metal: new THREE.MeshStandardMaterial({ color: look.metal, roughness: 0.3, metalness: 0.75 }),
      eye: new THREE.MeshStandardMaterial({ color: look.eye, emissive: look.eye, emissiveIntensity: 2.4, toneMapped: false }),
    }),
    [look],
  )
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])

  useFrame(({ clock }, dt) => {
    const now = clock.elapsedTime
    if (since.current.mood !== mood || since.current.t < 0) since.current = { mood, t: now }
    const age = now - since.current.t
    const t = now + phase
    const k = calm ? 0.25 : 1

    // Breathing, and a celebratory bounce for the winner.
    body.current.position.y = Math.sin(t * 1.7) * 0.006 * k + (mood === "win" ? Math.abs(Math.sin(t * 6)) * 0.07 * k : 0)

    let pitch = 0.1
    let roll = 0
    let yaw = gaze
    if (mood === "think") {
      roll = 0.15 + Math.sin(t * 0.8) * 0.04 * k
      yaw += Math.sin(t * 0.55) * 0.18 * k
    }
    if (mood === "happy") pitch = -0.06 + Math.sin(t * 5) * 0.04 * k
    if (mood === "sad") pitch = 0.34
    if (mood === "out") pitch = 0.6
    if (mood === "win") pitch = -0.22
    if (mood === "shock" && age < 0.8) yaw += Math.sin(age * 38) * 0.07 * k
    const h = head.current.rotation
    h.x = THREE.MathUtils.damp(h.x, pitch, 6, dt)
    h.y = THREE.MathUtils.damp(h.y, yaw, 4, dt)
    h.z = THREE.MathUtils.damp(h.z, roll, 5, dt)

    // Arms rest on the table, rise when celebrating, drop when out.
    const armTarget = mood === "win" ? -2.6 : mood === "out" ? 0.2 : ARM_PITCH
    armL.current.rotation.x = THREE.MathUtils.damp(armL.current.rotation.x, armTarget, 5, dt)
    armR.current.rotation.x = THREE.MathUtils.damp(armR.current.rotation.x, mood === "think" ? 2.2 : armTarget, 5, dt)

    // Blink every few seconds.
    const blink = (t % 4.3) < 0.12 || mood === "out" ? 0.12 : 1
    eyes.current.scale.y = THREE.MathUtils.damp(eyes.current.scale.y, blink, 30, dt)
    if (look.robot) mats.eye.emissiveIntensity = mood === "out" ? 0.2 : active ? 3.2 + Math.sin(t * 6) * 0.8 : 2.2
  })

  const arm = (side: -1 | 1, ref: React.RefObject<THREE.Group>) => (
    <group ref={ref} position={[side * 0.25, 1.08, 0]} rotation={[ARM_PITCH, 0, side * 0.06]}>
      <mesh geometry={look.robot ? G.rArm : G.arm} material={look.robot ? mats.metal : mats.shirt} position={[0, -0.24, 0]} />
      <mesh geometry={G.hand} material={look.robot ? mats.metal : mats.skin} position={[0, -0.48, 0]} />
    </group>
  )

  return (
    <group>
      <Chair />
      <group ref={body}>
        {look.robot ? (
          <mesh geometry={G.rTorso} material={mats.metal} position={[0, 0.9, 0.04]} castShadow />
        ) : (
          <mesh geometry={G.torso} material={mats.shirt} position={[0, 0.88, 0.04]} castShadow />
        )}
        {arm(-1, armL)}
        {arm(1, armR)}
        <mesh geometry={G.neck} material={look.robot ? mats.metal : mats.skin} position={[0, 1.18, 0.02]} />
        <group ref={head} position={[0, 1.36, 0.02]}>
          {look.robot ? <RobotHead mats={mats} mood={mood} active={active} eyesRef={eyes} /> : <HumanHead look={look} mats={mats} mood={mood} eyesRef={eyes} />}
        </group>
      </group>
    </group>
  )
}

type Mats = { skin: THREE.Material; hair: THREE.Material; shirt: THREE.Material; metal: THREE.Material; eye: THREE.Material }

function HumanHead({ look, mats, mood, eyesRef }: { look: Look; mats: Mats; mood: Mood; eyesRef: React.RefObject<THREE.Group> }) {
  // Brows: inner ends down when thinking, up when sad, raised when shocked.
  const browTilt = mood === "think" ? -0.28 : mood === "sad" || mood === "out" ? 0.32 : 0
  const browLift = mood === "shock" || mood === "happy" || mood === "win" ? 0.022 : 0
  return (
    <group>
      <mesh geometry={G.head} material={mats.skin} castShadow />
      <mesh geometry={G.ear} material={mats.skin} position={[-0.168, 0, 0]} />
      <mesh geometry={G.ear} material={mats.skin} position={[0.168, 0, 0]} />
      <mesh geometry={G.nose} material={mats.skin} position={[0, -0.01, -0.168]} />
      <group ref={eyesRef} position={[0, 0.035, 0]}>
        {[-1, 1].map((s) => (
          <group key={s} position={[s * 0.058, 0, -0.146]}>
            <mesh geometry={G.eyeWhite} material={M.white} />
            <mesh geometry={G.pupil} material={M.dark} position={[0, 0, -0.022]} />
          </group>
        ))}
      </group>
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={G.brow} material={mats.hair} position={[s * 0.058, 0.085 + browLift, -0.157]} rotation={[0, 0, -s * browTilt]} />
      ))}
      <Mouth mood={mood} />
      <Hair look={look} mats={mats} />
      <Accessory look={look} mats={mats} />
    </group>
  )
}

function Mouth({ mood }: { mood: Mood }) {
  if (mood === "shock") return <mesh geometry={G.oMouth} material={M.mouth} position={[0, -0.075, -0.158]} />
  if (mood === "think") return <mesh geometry={G.flatMouth} material={M.mouth} position={[0.012, -0.08, -0.158]} rotation={[0, 0, 0.12]} />
  const smile = mood === "happy" || mood === "win" || mood === "idle"
  return (
    <mesh
      geometry={G.arcMouth}
      material={M.mouth}
      position={[0, smile ? -0.055 : -0.1, -0.156]}
      rotation={[0, 0, smile ? Math.PI : 0]}
      scale={[1, mood === "idle" ? 0.45 : 1, 1]}
    />
  )
}

function Hair({ look, mats }: { look: Look; mats: Mats }) {
  if (look.accessory === "cap" || look.hairStyle === "bald") return null
  return (
    <group>
      {look.hairStyle !== "mohawk" && <mesh geometry={G.hairCap} material={mats.hair} position={[0, 0.012, 0.012]} rotation={[-0.25, 0, 0]} />}
      {look.hairStyle === "long" && <mesh geometry={G.hairBack} material={mats.hair} position={[0, -0.08, 0.07]} />}
      {look.hairStyle === "bun" && <mesh geometry={G.bun} material={mats.hair} position={[0, 0.15, 0.1]} />}
      {look.hairStyle === "mohawk" && <mesh geometry={G.mohawk} material={mats.hair} position={[0, 0.17, 0.02]} />}
      {look.hairStyle === "curly" &&
        [[-0.1, 0.12, 0.02], [0.1, 0.12, 0.02], [0, 0.16, 0.06], [-0.12, 0.06, 0.08], [0.12, 0.06, 0.08], [0, 0.12, -0.08]].map((p, i) => (
          <mesh key={i} geometry={G.curl} material={mats.hair} position={p as [number, number, number]} />
        ))}
    </group>
  )
}

function Accessory({ look, mats }: { look: Look; mats: Mats }) {
  if (look.accessory === "glasses")
    return (
      <group position={[0, 0.035, -0.172]}>
        <mesh geometry={G.lens} material={M.frame} position={[-0.058, 0, 0]} />
        <mesh geometry={G.lens} material={M.frame} position={[0.058, 0, 0]} />
        <mesh geometry={G.bridge} material={M.frame} />
      </group>
    )
  if (look.accessory === "cap")
    return (
      <group>
        <mesh geometry={G.capTop} material={mats.shirt} position={[0, 0.01, 0.01]} rotation={[-0.15, 0, 0]} />
        <mesh geometry={G.brim} material={mats.shirt} position={[0, 0.07, -0.12]} rotation={[0.12, Math.PI / 2, 0]} />
      </group>
    )
  if (look.accessory === "headphones")
    return (
      <group>
        <mesh geometry={G.band} material={M.frame} position={[0, 0.02, 0]} />
        <mesh geometry={G.earCup} material={M.frame} position={[-0.18, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
        <mesh geometry={G.earCup} material={M.frame} position={[0.18, 0, 0]} rotation={[0, 0, Math.PI / 2]} />
      </group>
    )
  return null
}

function RobotHead({ mats, mood, active, eyesRef }: { mats: Mats; mood: Mood; active: boolean; eyesRef: React.RefObject<THREE.Group> }) {
  // Robot "expressions" live in the eyes: squint when happy, droop when sad, wide when shocked.
  const eyeScale: [number, number, number] = mood === "happy" || mood === "win" ? [1.1, 0.45, 1] : mood === "shock" ? [1.3, 1.4, 1] : [1, 1, 1]
  const tilt = mood === "sad" || mood === "out" ? 0.35 : mood === "think" ? -0.2 : 0
  return (
    <group>
      <mesh geometry={G.rHead} material={mats.metal} castShadow />
      <mesh geometry={G.rVisor} material={M.visor} position={[0, 0.01, -0.136]} />
      <group ref={eyesRef} position={[0, 0.012, -0.148]}>
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={G.rEye} material={mats.eye} position={[s * 0.065, 0, 0]} rotation={[0, 0, -s * tilt]} scale={eyeScale} />
        ))}
      </group>
      <mesh geometry={G.rAntenna} material={M.frame} position={[0, 0.19, 0]} />
      <mesh geometry={G.rBulb} material={active ? mats.eye : M.frame} position={[0, 0.26, 0]} />
      <mesh geometry={G.ear} material={M.frame} position={[-0.18, 0, 0]} scale={[0.6, 1.4, 1.4]} />
      <mesh geometry={G.ear} material={M.frame} position={[0.18, 0, 0]} scale={[0.6, 1.4, 1.4]} />
    </group>
  )
}
