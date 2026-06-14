import * as THREE from 'three'
import { SPHEngine } from './physics/SPHEngine'
import { CubeCollider } from './physics/Collider'
import { Vec3 } from './utils/Vec3'
import { SceneManager } from './rendering/SceneManager'
import { FluidRenderer } from './rendering/FluidRenderer'
import { CubeMesh } from './rendering/CubeMesh'
import { ArcballController } from './interaction/Arcballcontroller'

/**
 * ─────────────────────────────────────────────────────────────
 *  MAIN — Étapes 1→5 : SPH + collisions + rendu + interaction + opti
 * ─────────────────────────────────────────────────────────────
 *
 *  Grâce aux optimisations de l'étape 5, on passe de 125 à 512
 *  particules tout en restant à 60fps.
 *
 *  Gains :
 *   - Kernels    : constantes précalculées, r² sans sqrt pour Poly6
 *   - SpatialGrid: hash entier, zéro allocation dans getNeighbors
 *   - SPHEngine  : forces inline (pas d'allocations Vec3 dans le hot path)
 */

// ─── Canvas ──────────────────────────────────────────────────
const canvas = document.querySelector<HTMLCanvasElement>('canvas#app')!

// ─── Rendu ───────────────────────────────────────────────────
const scene = new SceneManager(canvas)
const cubeMesh = new CubeMesh(scene.scene, 2.0)

// ─── Interaction ─────────────────────────────────────────────
const arcball = new ArcballController(cubeMesh.group, canvas, 1.8, 0.05)

const previousCubeQuaternion = new THREE.Quaternion()
const currentCubeQuaternion = new THREE.Quaternion()
const cubeAngularVelocity = new Vec3()

function updateCubeAngularVelocity(
    previous: THREE.Quaternion,
    current: THREE.Quaternion,
    dt: number,
    out: Vec3
): void {
    if (dt <= 0) {
        out.x = 0
        out.y = 0
        out.z = 0
        return
    }

    const delta = current.clone().multiply(previous.clone().invert())
    if (delta.w < 0) {
        delta.x *= -1
        delta.y *= -1
        delta.z *= -1
        delta.w *= -1
    }

    const w = Math.max(-1, Math.min(1, delta.w))
    const angle = 2 * Math.acos(w)
    const sinHalf = Math.sqrt(Math.max(0, 1 - w * w))

    if (sinHalf < 1e-6 || angle < 1e-6) {
        out.x = 0
        out.y = 0
        out.z = 0
        return
    }

    const scale = angle / (dt * sinHalf)
    out.x = delta.x * scale
    out.y = delta.y * scale
    out.z = delta.z * scale
}

// ─── Physique ────────────────────────────────────────────────
//
//  Hiérarchie des paramètres :
//
//    XSPH ε  → invisible, juste pour la stabilité numérique (anti-oscillation)
//    μ       → "colle" entre voisines : eau (0) → miel (2+)
//    k       → résistance à la compression : mou (20) → ferme (300+)
//    damping → frottement global de type "air", ralentit tout
//
const engine = new SPHEngine({
    h: 0.35,
    k: 80,
    mu: 0.0,
    damping: 0.999,    // fixe — purement numérique, hors UI
    xsph: 0.02,        // base de stabilité — μ y ajoute en plus (voir _xsphSmooth)
    gravity: new Vec3(0, -9.81, 0),
    maxVelocity: 5.0,
    particleRadius: 0.08,
    particleMass: 1.0,
})

// CubeCollider(taille, restitution, friction, particleRadius)
// friction=0.02 → mur quasi glissant pour que μ reste l'effet dominant
const collider = new CubeCollider(2.0, 0.05, 0.02, 0.08)
engine.collider = collider

// Spawn unifié : toujours à l'intérieur du cube, dans la moitié basse
const SPAWN_SPAN = 1.4         // largeur de la zone de spawn (sur 2.0 disponibles)
const SPAWN_Y_OFFSET = -0.6    // hauteur du bas du nuage de particules

const H_RATIO = 1.75            // h / spacing — fixe ~30 voisins par particule
const VISUAL_RATIO = 0.45       // rayon visuel / spacing — ajuste l'aspect "fluide continu"

/**
 * Spawn un nuage de particules. Calcule automatiquement :
 *  - h (rayon SPH) → maintient ~30 voisins peu importe le nombre
 *  - rayon visuel → maintient l'aspect "masse continue" peu importe le nombre
 * Renvoie le rayon visuel à utiliser pour le rendu.
 */
function spawnGrid(count: number): number {
    const side = Math.max(2, Math.round(Math.cbrt(count)))
    const spacing = SPAWN_SPAN / (side - 1)

    engine.setSmoothingRadius(Math.max(0.12, spacing * H_RATIO))

    const offset = new Vec3(-SPAWN_SPAN / 2, SPAWN_Y_OFFSET, -SPAWN_SPAN / 2)
    engine.initGrid(side, side, side, spacing, offset)

    return Math.max(0.025, spacing * VISUAL_RATIO)
}

let visualRadius = spawnGrid(512)

// ─── Fluid Renderer ──────────────────────────────────────────
const PALETTES: Record<string, [number, number]> = {
    water:  [0x1a4bff, 0x00eeff],
    lava:   [0xaa1010, 0xffaa00],
    acid:   [0x1a8a1a, 0xaaff66],
    milk:   [0xcccccc, 0xffffff],
    gold:   [0xaa6600, 0xffdd00],
    plasma: [0x6622aa, 0xff66ff],
}
let currentPalette: [number, number] = PALETTES.water

let fluidRenderer = new FluidRenderer(
    scene.scene,
    engine.particles.length,
    visualRadius
)
fluidRenderer.setPalette(currentPalette[0], currentPalette[1])

cubeMesh.group.updateMatrixWorld(true)
cubeMesh.group.getWorldQuaternion(previousCubeQuaternion)
collider.setTransform(cubeMesh.getWorldRotationMatrix3(), cubeAngularVelocity)

// ─── Stats ───────────────────────────────────────────────────
const statsEl = document.querySelector<HTMLDivElement>('#stats')
let frameCount = 0
let lastFpsTime = performance.now()
let physicsMs = 0

// ─── Boucle requestAnimationFrame ────────────────────────────
const PHYSICS_DT = 1 / 120
const PHYSICS_SUBSTEPS = 2
let lastFrameTime = performance.now()

// État auto-rotation (toggle du bouton plus bas)
let autoTilt = false
let autoTiltStart = 0
const AUTO_TILT_AXIS = new THREE.Vector3(1, 0, 0)
const AUTO_TILT_AMP = 0.6        // amplitude en rad (~34°)
const AUTO_TILT_OMEGA = 1.0      // vitesse angulaire (rad/s) → période ~6.3s

function animate(now: number): void {
    requestAnimationFrame(animate)

    // 1. Rotation du cube : soit auto-tilt (sinusoïde), soit arcball manuel
    if (autoTilt) {
        const t = (now - autoTiltStart) / 1000
        const angle = Math.sin(t * AUTO_TILT_OMEGA) * AUTO_TILT_AMP
        cubeMesh.group.quaternion.setFromAxisAngle(AUTO_TILT_AXIS, angle)
    } else {
        arcball.update()
    }
    cubeMesh.group.updateMatrixWorld(true)

    const frameDt = Math.max((now - lastFrameTime) / 1000, 1 / 240)
    cubeMesh.group.getWorldQuaternion(currentCubeQuaternion)
    updateCubeAngularVelocity(
        previousCubeQuaternion,
        currentCubeQuaternion,
        frameDt,
        cubeAngularVelocity
    )
    previousCubeQuaternion.copy(currentCubeQuaternion)
    lastFrameTime = now

    collider.setTransform(cubeMesh.getWorldRotationMatrix3(), cubeAngularVelocity)

    // 2. Physique (mesuré pour les stats)
    const t0 = performance.now()
    for (let i = 0; i < PHYSICS_SUBSTEPS; i++) {
        engine.step(PHYSICS_DT)
    }
    physicsMs = performance.now() - t0

    // 3. Rendu
    fluidRenderer.update(engine.particles)
    cubeMesh.pulse(now / 1000)
    scene.render()

    // 4. Stats
    frameCount++
    if (now - lastFpsTime > 500) {
        const fps = Math.round(frameCount / ((now - lastFpsTime) / 1000))
        if (statsEl) {
            statsEl.textContent =
                `${fps} fps | ${engine.particles.length} particules | phys ${physicsMs.toFixed(1)}ms | drag to rotate`
        }
        frameCount = 0
        lastFpsTime = now
    }
}

console.log(`🌊 fluid-3d — ${engine.particles.length} particules, moteur optimisé`)

// ─── Contrôles UI ────────────────────────────────────────────

const gravitySlider = document.querySelector<HTMLInputElement>('#gravitySlider')!
const gravityValue = document.querySelector<HTMLDivElement>('#gravityValue')!
const viscositySlider = document.querySelector<HTMLInputElement>('#viscositySlider')!
const viscosityValue = document.querySelector<HTMLDivElement>('#viscosityValue')!
const stiffnessSlider = document.querySelector<HTMLInputElement>('#stiffnessSlider')!
const stiffnessValue = document.querySelector<HTMLDivElement>('#stiffnessValue')!
const ballCountSlider = document.querySelector<HTMLInputElement>('#ballCountSlider')!
const ballCountValue = document.querySelector<HTMLDivElement>('#ballCountValue')!

function reinitializeParticles(count: number) {
    scene.scene.remove(fluidRenderer.mesh)
    fluidRenderer.dispose()
    engine.particles = []
    visualRadius = spawnGrid(count)
    fluidRenderer = new FluidRenderer(
        scene.scene,
        engine.particles.length,
        visualRadius
    )
    fluidRenderer.setPalette(currentPalette[0], currentPalette[1])
}

gravitySlider.addEventListener('input', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value)
    engine.config.gravity.y = -val
    gravityValue.textContent = val.toFixed(2)
})

viscositySlider.addEventListener('input', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value)
    engine.config.mu = val
    viscosityValue.textContent = val.toFixed(2)
})

stiffnessSlider.addEventListener('input', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value)
    engine.config.k = val
    stiffnessValue.textContent = val.toFixed(0)
})

ballCountSlider.addEventListener('input', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value)
    ballCountValue.textContent = val.toString()
    reinitializeParticles(val)
})

// ─── Presets (liquide × planète) ─────────────────────────────
interface Preset {
    gravity: number
    mu: number
    k: number
}

const PRESETS: Record<string, Preset> = {
    'water-earth':   { gravity: 9.81,  mu: 0.0,  k: 80  },
    'oil':           { gravity: 9.81,  mu: 5.0,  k: 60  },
    'honey':         { gravity: 9.81,  mu: 18.0, k: 160 },
    'water-moon':    { gravity: 1.62,  mu: 0.0,  k: 80  },
    'water-jupiter': { gravity: 24.79, mu: 0.0,  k: 80  },
    'zero-g':        { gravity: 0.0,   mu: 1.5,  k: 40  },
}

function applyPreset(name: string) {
    const p = PRESETS[name]
    if (!p) return

    gravitySlider.value = p.gravity.toString()
    engine.config.gravity.y = -p.gravity
    gravityValue.textContent = p.gravity.toFixed(2)

    viscositySlider.value = p.mu.toString()
    engine.config.mu = p.mu
    viscosityValue.textContent = p.mu.toFixed(2)

    stiffnessSlider.value = p.k.toString()
    engine.config.k = p.k
    stiffnessValue.textContent = p.k.toFixed(0)

    document.querySelectorAll<HTMLButtonElement>('.preset').forEach(b => {
        b.classList.toggle('active', b.dataset.preset === name)
    })
}

document.querySelectorAll<HTMLButtonElement>('.preset').forEach(btn => {
    btn.addEventListener('click', () => applyPreset(btn.dataset.preset!))
})

// ─── Palette couleurs ────────────────────────────────────────
function applyPalette(name: string) {
    const p = PALETTES[name]
    if (!p) return
    currentPalette = p
    fluidRenderer.setPalette(p[0], p[1])
    document.querySelectorAll<HTMLButtonElement>('.palette').forEach(b => {
        b.classList.toggle('active', b.dataset.palette === name)
    })
}

document.querySelectorAll<HTMLButtonElement>('.palette').forEach(btn => {
    btn.addEventListener('click', () => applyPalette(btn.dataset.palette!))
})

// ─── Auto-tilt (rotation lente du cube) ──────────────────────
const autoTiltBtn = document.querySelector<HTMLButtonElement>('#autoTiltBtn')!
autoTiltBtn.addEventListener('click', () => {
    autoTilt = !autoTilt
    autoTiltStart = performance.now()
    autoTiltBtn.classList.toggle('active', autoTilt)
    autoTiltBtn.textContent = autoTilt ? '■ Stop rotation' : '▶ Auto-rotation'
})

requestAnimationFrame(animate)