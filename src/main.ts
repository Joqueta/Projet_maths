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
const engine = new SPHEngine({
    h: 0.25,
    restDensity: 1000,
    k: 1500,
    mu: 0.8,
    damping: 0.9975,
    gravity: new Vec3(0, -9.81, 0),
    wallBounce: 0.95,
    maxVelocity: 3.0,
    particleRadius: 0.05,
})

const collider = new CubeCollider(2.0, 0.2, 0.1, 0.05)
engine.collider = collider

// 8×8×8 = 512 particules — possible grâce aux optimisations
engine.initGrid(8, 8, 8, 0.18, new Vec3(-0.63, -0.5, -0.63))

// ─── Fluid Renderer ──────────────────────────────────────────
let fluidRenderer = new FluidRenderer(
    scene.scene,
    engine.particles.length,
    0.05    // sphères légèrement plus petites pour 512 particules
)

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

function animate(now: number): void {
    requestAnimationFrame(animate)

    // 1. Inertie rotation
    arcball.update()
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
const frictionSlider = document.querySelector<HTMLInputElement>('#frictionSlider')!
const frictionValue = document.querySelector<HTMLDivElement>('#frictionValue')!
const ballCountSlider = document.querySelector<HTMLInputElement>('#ballCountSlider')!
const ballCountValue = document.querySelector<HTMLDivElement>('#ballCountValue')!

function reinitializeParticles(count: number) {
    // Détruire le rendu actuel
    scene.scene.remove(fluidRenderer.mesh)
    fluidRenderer.dispose()

    // Vider et reinitialiser le moteur
    engine.particles = []

    // Calculer une nouvelle grille
    const side = Math.round(Math.cbrt(count))
    const spacing = 0.2
    const offset = new Vec3(
        -(side - 1) * spacing / 2,
        -0.5,
        -(side - 1) * spacing / 2
    )
    engine.initGrid(side, side, side, spacing, offset)

    // Recréer le rendu
    fluidRenderer = new FluidRenderer(
        scene.scene,
        engine.particles.length,
        0.05
    )
}

gravitySlider.addEventListener('input', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value)
    engine.config.gravity.y = -val
    gravityValue.textContent = val.toFixed(2)
})

frictionSlider.addEventListener('input', (e) => {
    const val = parseFloat((e.target as HTMLInputElement).value)
    engine.config.damping = val
    frictionValue.textContent = val.toFixed(4)
})

ballCountSlider.addEventListener('input', (e) => {
    const val = parseInt((e.target as HTMLInputElement).value)
    ballCountValue.textContent = val.toString()
    reinitializeParticles(val)
})

requestAnimationFrame(animate)