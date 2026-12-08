// The 3D game room. Loaded lazily: three.js only downloads when a player opens a table.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei"
import * as THREE from "three"
import { Chair, Character, type Mood } from "./Character.tsx"
import { Cup, DICE_SPOTS, Die } from "./Props.tsx"
import { lookFor, type Look } from "./avatar.ts"
import { dartboardTexture, feltTexture, floorTexture, neonTexture, wallTexture, woodTexture } from "./textures.ts"
import { countOf, playerColor } from "../lib/players.ts"

export type ScenePlayer = { address: string; name: string; dice: number; isBot: boolean }

export type SceneProps = {
  maxPlayers: number
  players: ScenePlayer[] // index = seat
  mySeat: number // -1 when watching
  turn: number // -1 when nobody is to move
  phase: number
  round: number
  bid: { quantity: number; face: number; bidder: number } | null
  revealing: { challenger: number; bidder: number; quantity: number; face: number } | null
  verdict: { stands: boolean; loser: number; bidder: number; challenger: number; quantity: number; face: number; revealed: number; exact: boolean } | null
  winner: number // seat, or -1
  myDice: (number | undefined)[]
  needPermit: boolean
  onNeedPermit: () => void
  onesWild: boolean
}

const PHASE = { Open: 1, PaymentCheck: 2, Bidding: 3, Revealing: 4, Finished: 5, Cancelled: 6 }
// A real 6-seat table is about 2.3 m across.
const TABLE_R = 1.15
const TABLE_Y = 0.78
const SEAT_R = 1.52
const CUP_R = 0.78

type Vec3 = [number, number, number]
const at = (angle: number, r: number, y = 0): Vec3 => [Math.sin(angle) * r, y, Math.cos(angle) * r]

/** The viewer sits nearest the camera (angle 0). Everyone else spreads over the far side, in turn order. */
function seatAngles(maxPlayers: number, mySeat: number) {
  const angles = new Array<number>(maxPlayers).fill(0)
  const others: number[] = []
  for (let step = 1; step <= maxPlayers; step++) {
    const s = mySeat >= 0 ? (mySeat + step) % maxPlayers : step - 1
    if (s !== mySeat) others.push(s)
  }
  const a0 = 0.42 * Math.PI
  const a1 = 1.58 * Math.PI
  others.forEach((s, i) => (angles[s] = others.length === 1 ? Math.PI : a1 - ((i + 0.5) * (a1 - a0)) / others.length))
  return angles
}

function moodFor(seat: number, p: SceneProps): Mood {
  const player = p.players[seat]
  if (p.phase === PHASE.Finished) return p.winner === seat ? "win" : player.dice === 0 ? "out" : "sad"
  if (p.phase >= PHASE.Bidding && player.dice === 0) return "out"
  if (p.revealing) return seat === p.revealing.bidder ? "shock" : seat === p.revealing.challenger ? "think" : "idle"
  if (p.verdict) {
    if (seat === p.verdict.loser) return "sad"
    if (seat === p.verdict.bidder || seat === p.verdict.challenger) return "happy"
  }
  return seat === p.turn ? "think" : "idle"
}

type Label = { key: string; anchor: Vec3; content: ReactNode }

export default function TableScene(props: SceneProps) {
  const [quality, setQuality] = useState<"high" | "low">("high")
  const [peek, setPeek] = useState(false)
  const calm = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, [])
  const angles = useMemo(() => seatAngles(props.maxPlayers, props.mySeat), [props.maxPlayers, props.mySeat])
  const labelEls = useRef<Record<string, HTMLDivElement | null>>({})

  // New dice each round: put the cup back down.
  useEffect(() => setPeek(false), [props.round])

  const togglePeek = () => (props.needPermit ? props.onNeedPermit() : setPeek((v) => !v))
  const seated = props.mySeat >= 0 && !!props.players[props.mySeat]
  const myDice = seated ? props.players[props.mySeat].dice : 0
  const canPeek = seated && myDice > 0 && (props.phase === PHASE.Bidding || props.phase === PHASE.Revealing)

  const labels: Label[] = angles.flatMap((angle, seat): Label[] => {
    if (seat === props.mySeat) return []
    const anchor = at(angle, SEAT_R, 1.86)
    const pl = props.players[seat]
    return [{ key: `seat-${seat}`, anchor, content: pl ? <NameTag p={props} seat={seat} /> : <EmptySeat /> }]
  })
  if (props.bid && props.phase === PHASE.Bidding && !peek) {
    labels.push({ key: "bid", anchor: [0.2, TABLE_Y + 0.08, 0], content: <span className="num block -translate-y-1/2 rounded-full bg-black/75 px-3 py-0.5 font-display text-2xl font-semibold text-white shadow">× {props.bid.quantity}</span> })
  }

  return (
    <div className="relative h-full w-full select-none">
      <Canvas
        shadows={quality === "high"}
        dpr={quality === "high" ? [1, 1.75] : 1}
        gl={{ antialias: true, powerPreference: "high-performance", stencil: false }}
        camera={{ fov: 48, near: 0.1, far: 40, position: [0, 2.05, 2.8] }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping
          gl.toneMappingExposure = 1.05
        }}
        aria-hidden
      >
        <PerformanceMonitor flipflops={3} onDecline={() => setQuality("low")} onIncline={() => setQuality("high")} onFallback={() => setQuality("low")} />
        <color attach="background" args={["#0a0c0b"]} />
        <fog attach="fog" args={["#0a0c0b", 6, 15]} />
        <Lights />
        <Room />
        <TableModel />
        <Seats {...props} angles={angles} peek={peek} onCupClick={togglePeek} calm={calm} />
        <CenterPiece {...props} calm={calm} />
        <CameraRig mySeat={props.mySeat} peek={peek} />
        <LabelProjector labels={labels} els={labelEls} />
        <Environment resolution={64} frames={1} environmentIntensity={0.55}>
          <Lightformer form="circle" intensity={4} color="#ffd6a0" position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={3} />
          <Lightformer form="rect" intensity={1} color="#ff6fa8" position={[0, 2, -6]} scale={[6, 1.5, 1]} />
          <Lightformer form="rect" intensity={0.5} color="#9fb4ff" position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        </Environment>
        <Probe />
      </Canvas>

      {/* Labels: DOM nodes moved by LabelProjector every frame. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {labels.map((l) => (
          <div key={l.key} ref={(el) => void (labelEls.current[l.key] = el)} className="absolute left-0 top-0 will-change-transform" style={{ visibility: "hidden" }}>
            {l.content}
          </div>
        ))}
      </div>

      {/* Bottom bar: what is happening, and the peek control. Kept low so it never covers a player. */}
      <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-center gap-2">
        <div className="pointer-events-none">
          <StatusBanner p={props} />
        </div>
        {canPeek && (
          <button className="btn btn-primary px-4 py-2 text-sm shadow-lg" onClick={togglePeek} aria-pressed={peek}>
            {props.needPermit ? "See your dice" : peek ? "Hide" : "Peek"}
          </button>
        )}
      </div>
    </div>
  )
}

// ── lighting and room ────────────────────────────────────────────────────────

function Lights() {
  return (
    <>
      <ambientLight intensity={0.16} color="#9fb4ff" />
      <hemisphereLight args={["#ffe2b8", "#120c08", 0.35]} />
      <spotLight
        position={[0, 2.9, 0]}
        angle={0.85}
        penumbra={0.65}
        intensity={40}
        distance={8}
        decay={1.6}
        color="#ffd6a0"
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
      />
      <pointLight position={[0, 2.7, -6.6]} color="#ff4f9a" intensity={8} distance={7} decay={1.5} />
      <pointLight position={[-5, 2.3, -3]} color="#ffb070" intensity={5} distance={7} decay={1.5} />
      <pointLight position={[5, 2.3, -3]} color="#ffb070" intensity={4} distance={7} decay={1.5} />
    </>
  )
}

const ROOM_R = 7.5

function Room() {
  const mats = useMemo(
    () => ({
      floor: new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.82 }),
      wall: new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 1, side: THREE.BackSide }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#0d0f0e", roughness: 1 }),
      neon: new THREE.MeshBasicMaterial({ map: neonTexture("LIAR'S TALLY"), transparent: true, toneMapped: false }),
      dart: new THREE.MeshStandardMaterial({ map: dartboardTexture(), roughness: 0.7 }),
      shade: new THREE.MeshStandardMaterial({ color: "#1d2a24", roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide }),
      bulb: new THREE.MeshBasicMaterial({ color: "#fff1d0", toneMapped: false }),
    }),
    [],
  )
  const dartAngle = 1.3 * Math.PI
  return (
    <group>
      <mesh material={mats.floor} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[26, 26]} />
      </mesh>
      <mesh material={mats.wall} position={[0, 2.5, 0]}>
        <cylinderGeometry args={[ROOM_R, ROOM_R, 5, 48, 1, true]} />
      </mesh>
      <mesh material={mats.ceiling} position={[0, 5, 0]} rotation-x={Math.PI / 2}>
        <circleGeometry args={[ROOM_R, 48]} />
      </mesh>
      <mesh material={mats.neon} position={[0, 2.6, -ROOM_R + 0.1]}>
        <planeGeometry args={[3.4, 0.85]} />
      </mesh>
      <mesh material={mats.dart} position={at(dartAngle, ROOM_R - 0.08, 1.75)} rotation-y={dartAngle + Math.PI}>
        <circleGeometry args={[0.45, 48]} />
      </mesh>
      {/* Pendant lamp over the table */}
      <mesh material={mats.shade} position={[0, 2.98, 0]}>
        <coneGeometry args={[0.42, 0.3, 40, 1, true]} />
      </mesh>
      <mesh material={mats.bulb} position={[0, 2.88, 0]}>
        <sphereGeometry args={[0.085, 16, 12]} />
      </mesh>
      <mesh material={mats.shade} position={[0, 4.05, 0]}>
        <cylinderGeometry args={[0.008, 0.008, 1.9, 6]} />
      </mesh>
    </group>
  )
}

function TableModel() {
  const mats = useMemo(() => {
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), color: "#c08a5c", roughness: 0.42 })
    const felt = new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 0.96 })
    return { wood, felt }
  }, [])
  return (
    <group>
      <mesh material={[mats.wood, mats.felt, mats.wood]} position={[0, TABLE_Y - 0.03, 0]} receiveShadow>
        <cylinderGeometry args={[TABLE_R, TABLE_R, 0.06, 96]} />
      </mesh>
      <mesh material={mats.wood} position={[0, TABLE_Y, 0]} rotation-x={Math.PI / 2} castShadow receiveShadow>
        <torusGeometry args={[TABLE_R, 0.06, 16, 96]} />
      </mesh>
      <mesh material={mats.wood} position={[0, TABLE_Y - 0.1, 0]}>
        <cylinderGeometry args={[TABLE_R * 0.97, TABLE_R * 0.93, 0.12, 64, 1, true]} />
      </mesh>
      <mesh material={mats.wood} position={[0, 0.36, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.24, 0.72, 32]} />
      </mesh>
      <mesh material={mats.wood} position={[0, 0.03, 0]} receiveShadow>
        <cylinderGeometry args={[0.55, 0.6, 0.06, 48]} />
      </mesh>
    </group>
  )
}

// ── players ──────────────────────────────────────────────────────────────────

type SeatsProps = SceneProps & { angles: number[]; peek: boolean; onCupClick: () => void; calm: boolean }

function Seats(p: SeatsProps) {
  const [rolling, setRolling] = useState(false)
  const lastRound = useRef(p.round)

  // A new round means fresh dice: rattle every cup for a moment.
  useEffect(() => {
    if (p.round === lastRound.current) return
    lastRound.current = p.round
    setRolling(true)
    const t = setTimeout(() => setRolling(false), 1300)
    return () => clearTimeout(t)
  }, [p.round])

  // Keyed by addresses, not by the players array, which is rebuilt on every table poll. A new look would
  // otherwise recreate (and dispose) every character's materials every two seconds.
  const lookKey = p.players.map((pl) => `${pl.address}:${pl.isBot}`).join(",")
  const looks = useMemo(() => p.players.map((pl) => lookFor(pl.address, pl.isBot)), [lookKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const inPlay = p.phase === PHASE.Bidding || p.phase === PHASE.Revealing

  return (
    <group>
      {p.angles.map((angle, seat) => {
        const player = p.players[seat]
        const isMe = seat === p.mySeat
        const cupPos = at(angle, CUP_R, TABLE_Y)
        const out = !player || (p.phase >= PHASE.Bidding && player.dice === 0)
        const showCup = !!player && !out && p.phase !== PHASE.Cancelled
        const shaking = (rolling && inPlay) || (p.phase === PHASE.Revealing && !out)
        const active = p.phase === PHASE.Bidding && p.turn === seat

        if (isMe) {
          return (
            <group key={seat}>
              {player && <MyHands look={looks[seat]} />}
              {showCup && (
                <>
                  <Cup
                    position={cupPos}
                    facing={angle}
                    lifted={p.peek}
                    shaking={shaking}
                    active={active}
                    calm={p.calm}
                    onClick={(e) => {
                      e.stopPropagation()
                      p.onCupClick()
                    }}
                  />
                  {DICE_SPOTS.slice(0, player.dice).map(([x, z], i) => (
                    <Die key={`${p.round}-${i}`} value={p.myDice[i]} position={[cupPos[0] + x, TABLE_Y, cupPos[2] + z]} yaw={i * 1.3 + 0.4} />
                  ))}
                </>
              )}
            </group>
          )
        }

        const pos = at(angle, SEAT_R)
        if (!player) {
          return (
            <group key={seat} position={pos} rotation-y={angle}>
              <Chair />
            </group>
          )
        }

        const gazeAt = p.turn >= 0 && p.turn !== seat ? at(p.angles[p.turn], p.turn === p.mySeat ? 2.4 : SEAT_R) : null
        return (
          <group key={seat}>
            <group position={pos} rotation-y={angle}>
              <Character look={looks[seat]} mood={moodFor(seat, p)} active={active} gaze={gazeAt ? gazeYaw(pos, angle, gazeAt) : 0} calm={p.calm} />
            </group>
            {showCup && <Cup position={cupPos} facing={angle} lifted={false} shaking={shaking} active={active} calm={p.calm} />}
          </group>
        )
      })}
    </group>
  )
}

/** Your own forearms resting on the table edge, so the view reads as sitting at the table. */
const FOREARM = new THREE.CapsuleGeometry(0.038, 0.3, 6, 12)
const HAND = new THREE.SphereGeometry(0.05, 16, 12)
function MyHands({ look }: { look: Look }) {
  const mats = useMemo(
    () => ({
      sleeve: new THREE.MeshStandardMaterial({
        color: new THREE.Color(look.robot ? look.metal : look.shirt).multiplyScalar(0.55),
        roughness: look.robot ? 0.3 : 0.85,
        metalness: look.robot ? 0.75 : 0,
      }),
      skin: new THREE.MeshStandardMaterial({ color: look.robot ? look.metal : look.skin, roughness: 0.6, metalness: look.robot ? 0.75 : 0 }),
    }),
    [look],
  )
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats])
  return (
    <group>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.3, TABLE_Y + 0.04, 1.38]} rotation={[-Math.PI / 2 + 0.1, 0, s * -0.5]}>
          <mesh geometry={FOREARM} material={mats.sleeve} position={[0, 0.17, 0]} castShadow />
          <mesh geometry={HAND} material={mats.skin} position={[0, 0.37, 0]} scale={[1, 1.2, 0.65]} castShadow />
        </group>
      ))}
    </group>
  )
}

/** Head yaw (in the seat's local frame) that turns a character toward a point. */
function gazeYaw(pos: Vec3, angle: number, target: Vec3) {
  const dx = target[0] - pos[0]
  const dz = target[2] - pos[2]
  const lx = dx * Math.cos(angle) - dz * Math.sin(angle)
  const lz = dx * Math.sin(angle) + dz * Math.cos(angle)
  return THREE.MathUtils.clamp(Math.atan2(-lx, -lz), -0.9, 0.9)
}

function NameTag({ p, seat }: { p: SceneProps; seat: number }) {
  const pl = p.players[seat]
  const out = p.phase >= PHASE.Bidding && pl.dice === 0
  const turn = p.phase === PHASE.Bidding && p.turn === seat
  const bidding = p.bid && p.bid.bidder === seat && p.phase === PHASE.Bidding
  const pips = p.phase >= PHASE.Bidding ? pl.dice : 0
  return (
    <div className={`flex -translate-x-1/2 -translate-y-full flex-col items-center gap-1 ${out && p.phase !== PHASE.Finished ? "opacity-50" : ""}`}>
      {bidding && (
        <div key={`${p.bid!.quantity}-${p.bid!.face}`} className="pop whitespace-nowrap rounded-2xl bg-white px-3 py-0.5 font-display text-lg font-semibold text-black shadow-lg">
          {countOf(p.bid!.quantity, p.bid!.face)}
        </div>
      )}
      <div className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-extrabold shadow ${p.winner === seat || turn ? "bg-accent text-accent-ink" : "bg-black/75 text-white"}`}>
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: playerColor(seat) }} />
        {pl.name}
      </div>
      {pips > 0 && (
        <div className="flex gap-0.5" aria-label={`${pips} dice`}>
          {Array.from({ length: pips }).map((_, i) => (
            <span key={i} className="h-2 w-2 rounded-[3px] bg-white/85" />
          ))}
        </div>
      )}
    </div>
  )
}

function EmptySeat() {
  return <div className="-translate-x-1/2 -translate-y-full whitespace-nowrap rounded-full border border-dashed border-white/40 bg-black/50 px-2.5 py-0.5 text-sm text-white/75">Empty</div>
}

// ── centre of the table ──────────────────────────────────────────────────────

const RING_GEO = new THREE.TorusGeometry(0.27, 0.012, 12, 96)

/** The current bid as a big die in the middle, ringed by light: blue while the count runs under encryption,
 *  then green if the bid stood or red if it was a lie. */
function CenterPiece(p: SceneProps & { calm: boolean }) {
  const ring = useRef<THREE.Mesh>(null!)
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ffc93c", toneMapped: false, transparent: true }), [])
  const die = useRef<THREE.Group>(null!)
  const revealing = p.phase === PHASE.Revealing
  // Same hues as the info, ok, bad and accent tokens in index.css.
  const color = revealing ? "#7cc8ff" : p.verdict ? (p.verdict.stands ? "#6fe0a8" : "#ff7b6b") : "#ffc93c"
  const face = p.revealing?.face ?? p.bid?.face ?? p.verdict?.face

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    ringMat.color.set(color)
    ring.current.visible = !!face && p.phase !== PHASE.Finished
    ring.current.scale.setScalar(revealing && !p.calm ? 1 + Math.sin(t * 5) * 0.07 : 1)
    ringMat.opacity = revealing ? 0.55 + Math.sin(t * 5) * 0.35 : 0.85
    if (die.current) die.current.rotation.y = revealing && !p.calm ? t * 1.6 : 0.5
  })

  return (
    <group>
      <mesh ref={ring} geometry={RING_GEO} material={ringMat} rotation-x={Math.PI / 2} position={[0, TABLE_Y + 0.004, 0]} />
      {face && p.phase !== PHASE.Finished && (
        <group ref={die}>
          <Die value={face} position={[0, TABLE_Y, 0]} yaw={0} scale={2.2} />
        </group>
      )}
    </group>
  )
}

/** One short line, same wording as the flat view. Colour and motion carry the mood. */
function StatusBanner({ p }: { p: SceneProps }) {
  const name = (s: number) => (s === p.mySeat ? "You" : p.players[s]?.name ?? `Seat ${s + 1}`)
  // The verdict has the line for a moment, then it goes back to saying whose turn it is.
  const [verdictShown, setVerdictShown] = useState(true)
  useEffect(() => {
    setVerdictShown(true)
    const t = setTimeout(() => setVerdictShown(false), 3500)
    return () => clearTimeout(t)
  }, [p.round])
  // The base carries no text colour, so each state sets exactly one (utility order would otherwise decide).
  const pill = "reveal-in whitespace-nowrap rounded-full border border-white/15 bg-black/75 px-5 py-1.5 text-center font-display text-2xl font-semibold shadow-xl backdrop-blur"
  const plain = `${pill} text-white`
  if (p.phase === PHASE.Open) return <div className={plain}>Waiting for players</div>
  if (p.phase === PHASE.PaymentCheck) return <div className={plain}>Checking buy-ins…</div>
  if (p.phase === PHASE.Cancelled) return <div className={plain}>Table cancelled</div>
  if (p.phase === PHASE.Finished) {
    const w = name(p.winner)
    return (
      <div className={`${plain} glow-ok`}>
        <span data-testid="winner" className="text-accent">{w}</span> {w === "You" ? "win" : "wins"}!
      </div>
    )
  }
  if (p.revealing) return <div className={`${pill} shake text-bad`}>Liar!</div>
  if (p.verdict && verdictShown) return <div className={`${pill} ${p.verdict.stands ? "glow-ok text-ok" : "glow-bad text-bad"}`}>{p.verdict.stands ? "Bid stood" : "It was a lie"}</div>
  if (p.turn < 0) return <div className={plain}>Round {p.round}</div>
  return <div className={plain}>{p.turn === p.mySeat ? "Your turn" : `${name(p.turn)}'s turn`}</div>
}

// ── camera, labels and diagnostics ──────────────────────────────────────────

/**
 * Raised seat view from your chair, with slight head movement following the pointer. Leans in to peek.
 * Distance adapts to the viewport's aspect ratio so every seat stays in frame on wide and tall screens.
 */
const FRAME_HALF_WIDTH = 1.55 // metres either side of centre that must stay visible (side players)
function CameraRig({ mySeat, peek }: { mySeat: number; peek: boolean }) {
  const { camera, size, pointer } = useThree()
  const look = useMemo(() => new THREE.Vector3(), [])
  const target = useMemo(() => new THREE.Vector3(), [])
  const aim = useMemo(() => new THREE.Vector3(0, 0.8, -0.3), [])
  useFrame((_, dt) => {
    const cam = camera as THREE.PerspectiveCamera
    const aspect = size.width / size.height
    const fov = aspect < 1.1 ? 60 : 48
    if (cam.fov !== fov) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    const halfH = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect)
    const fit = FRAME_HALF_WIDTH / Math.tan(halfH) + 0.45
    const z = Math.max(mySeat >= 0 ? 2.8 : 3.1, fit)
    if (peek) target.set(0, 1.42, 1.62)
    else target.set(0, 0.8 + z * 0.45, z)
    target.x += pointer.x * 0.18
    target.y += pointer.y * 0.06
    camera.position.x = THREE.MathUtils.damp(camera.position.x, target.x, 3, dt)
    camera.position.y = THREE.MathUtils.damp(camera.position.y, target.y, 3, dt)
    camera.position.z = THREE.MathUtils.damp(camera.position.z, target.z, 3, dt)
    look.set(0, peek ? 0.76 : 0.82, peek ? 0.7 : -0.3)
    aim.x = THREE.MathUtils.damp(aim.x, look.x, 4, dt)
    aim.y = THREE.MathUtils.damp(aim.y, look.y, 4, dt)
    aim.z = THREE.MathUtils.damp(aim.z, look.z, 4, dt)
    camera.lookAt(aim)
  })
  return null
}

/** Moves each label's DOM node to its anchor's screen position. One loop for all labels. */
function LabelProjector({ labels, els }: { labels: Label[]; els: React.RefObject<Record<string, HTMLDivElement | null>> }) {
  const { camera, size } = useThree()
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    for (const l of labels) {
      const el = els.current?.[l.key]
      if (!el) continue
      v.set(l.anchor[0], l.anchor[1], l.anchor[2]).project(camera)
      const visible = v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2
      el.style.visibility = visible ? "visible" : "hidden"
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`
    }
  })
  return null
}

/** Exposes the peak draw calls and triangles per second, so tests can check the rendering budget. */
function Probe() {
  const gl = useThree((s) => s.gl)
  const peak = useRef({ calls: 0, triangles: 0, since: 0 })
  useFrame(({ clock }) => {
    const p = peak.current
    p.calls = Math.max(p.calls, gl.info.render.calls)
    p.triangles = Math.max(p.triangles, gl.info.render.triangles)
    if (clock.elapsedTime - p.since > 1) {
      ;(window as unknown as { __three?: object }).__three = { calls: p.calls, triangles: p.triangles }
      peak.current = { calls: 0, triangles: 0, since: clock.elapsedTime }
    }
  })
  return null
}
