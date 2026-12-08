// Dice cups and dice. One shared geometry and material per kind, so a full table stays at a few dozen draws.
import { useRef } from "react"
import { useFrame, type ThreeEvent } from "@react-three/fiber"
import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { diceAtlas, unknownDie } from "./textures.ts"

export const DIE_SIZE = 0.052

// ── cup ──────────────────────────────────────────────────────────────────────
// Upside-down leather cup: the open end rests on the felt (y = 0), the closed end is up.
const CUP_GEO = new THREE.LatheGeometry(
  [
    new THREE.Vector2(0.0, 0.25),
    new THREE.Vector2(0.105, 0.25),
    new THREE.Vector2(0.114, 0.24),
    new THREE.Vector2(0.135, 0.04),
    new THREE.Vector2(0.146, 0.012),
    new THREE.Vector2(0.146, 0.0),
  ],
  48,
)
const CUP_RIM = new THREE.TorusGeometry(0.145, 0.01, 8, 48)
const CUP_MAT = new THREE.MeshStandardMaterial({ color: "#5b2c17", roughness: 0.55, side: THREE.DoubleSide })
const STITCH_MAT = new THREE.MeshStandardMaterial({ color: "#c79a5b", roughness: 0.6 })
const RING_GEO = new THREE.TorusGeometry(0.21, 0.012, 8, 64)
const RING_MAT = new THREE.MeshBasicMaterial({ color: "#f2b33d", toneMapped: false, transparent: true, opacity: 0.9 })

type CupProps = {
  position: [number, number, number]
  facing: number // y-rotation so a lifted cup tips toward its owner
  lifted: boolean
  shaking: boolean
  active: boolean
  calm: boolean
  onClick?: (e: ThreeEvent<MouseEvent>) => void
}

export function Cup({ position, facing, lifted, shaking, active, calm, onClick }: CupProps) {
  const cup = useRef<THREE.Group>(null!)
  const ring = useRef<THREE.Mesh>(null!)
  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime
    const g = cup.current
    const jitter = shaking && !calm ? 1 : 0
    // Lifted: raised and slid back toward the table centre, mouth tipped toward its owner.
    g.position.y = THREE.MathUtils.damp(g.position.y, lifted ? 0.26 : 0, 9, dt) + jitter * Math.abs(Math.sin(t * 31)) * 0.012
    g.position.z = THREE.MathUtils.damp(g.position.z, lifted ? -0.2 : 0, 9, dt)
    g.rotation.x = THREE.MathUtils.damp(g.rotation.x, lifted ? -0.95 : 0, 9, dt)
    g.rotation.z = jitter * Math.sin(t * 37) * 0.07
    if (ring.current) {
      ring.current.visible = active
      ring.current.scale.setScalar(1 + Math.sin(t * 4) * 0.04)
    }
  })
  return (
    <group position={position} rotation={[0, facing, 0]}>
      <mesh ref={ring} geometry={RING_GEO} material={RING_MAT} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} />
      <group ref={cup}>
        <mesh
          geometry={CUP_GEO}
          material={CUP_MAT}
          castShadow
          onClick={onClick}
          onPointerOver={() => onClick && (document.body.style.cursor = "pointer")}
          onPointerOut={() => (document.body.style.cursor = "")}
        />
        <mesh geometry={CUP_RIM} material={STITCH_MAT} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} />
      </group>
    </group>
  )
}

// ── dice ─────────────────────────────────────────────────────────────────────
// Box face order is +x, -x, +y, -y, +z, -z. Opposite faces add up to 7, like a real die.
const FACE_ON = [3, 4, 1, 6, 2, 5]

const DIE_GEO = (() => {
  const g = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, DIE_SIZE * 0.17)
  // Remap each face's UVs into its cell of the 3 x 2 atlas, so a die is one draw call with one material.
  // Box faces never share vertices, so each vertex is remapped exactly once. RoundedBoxGeometry is
  // non-indexed (group ranges are vertex ranges), but handle an index too in case that ever changes.
  const uv = g.attributes.uv as THREE.BufferAttribute
  for (const [i, group] of g.groups.entries()) {
    const face = FACE_ON[i]
    const col = (face - 1) % 3
    const row = Math.floor((face - 1) / 3)
    const verts = new Set<number>()
    for (let k = group.start; k < group.start + group.count; k++) verts.add(g.index ? g.index.getX(k) : k)
    for (const v of verts) uv.setXY(v, (col + uv.getX(v)) / 3, 1 - (row + 1) / 2 + uv.getY(v) / 2)
  }
  g.clearGroups()
  return g
})()
const PLAIN_GEO = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 3, DIE_SIZE * 0.17)
const DIE_MAT = new THREE.MeshStandardMaterial({ map: diceAtlas(), roughness: 0.28 })
const UNKNOWN_MAT = new THREE.MeshStandardMaterial({ map: unknownDie(), roughness: 0.28 })

// Rotation that brings face n to the top.
const TOP: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
}

export function Die({ value, position, yaw, scale = 1 }: { value?: number; position: [number, number, number]; yaw: number; scale?: number }) {
  return (
    <group position={position} rotation={[0, yaw, 0]} scale={scale}>
      <mesh
        geometry={value ? DIE_GEO : PLAIN_GEO}
        material={value ? DIE_MAT : UNKNOWN_MAT}
        rotation={value ? TOP[value] : [0, 0, 0]}
        position={[0, DIE_SIZE / 2, 0]}
        castShadow
      />
    </group>
  )
}

/** Where up to five dice sit under a cup: a tight cluster that fits inside the cup's mouth. */
export const DICE_SPOTS: [number, number][] = [
  [-0.032, 0.022],
  [0.034, 0.026],
  [0.0, -0.036],
  [-0.06, -0.03],
  [0.064, -0.028],
]
