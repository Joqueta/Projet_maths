import { Particle } from './Particle'
import { Vec3 } from '../utils/Vec3'
import { Collider } from './Collider'

/**
 * ─────────────────────────────────────────────────────────────
 *  PARAMÈTRES DE SIMULATION
 * ─────────────────────────────────────────────────────────────
 */
export interface SPHConfig {
    h: number
    restDensity: number
    k: number
    mu: number
    damping: number
    gravity: Vec3
    wallBounce: number
    maxVelocity: number
    particleRadius: number
}

export const DEFAULT_CONFIG: SPHConfig = {
    h: 0.3,
    restDensity: 1000,
    k: 2000,
    mu: 1.0,
    damping: 0.9975,
    gravity: new Vec3(0, -9.81, 0),
    wallBounce: 0.95,
    maxVelocity: 3.0,
    particleRadius: 0.05,
}

// ─────────────────────────────────────────────────────────────

export class SPHEngine {
    particles: Particle[] = []
    config: SPHConfig
    collider: Collider | null = null

    constructor(config: Partial<SPHConfig> = {}) {
        this.config = { ...DEFAULT_CONFIG, ...config }
    }

    // ─── Initialisation ────────────────────────────────────────

    initGrid(
        countX: number,
        countY: number,
        countZ: number,
        spacing: number,
        offset: Vec3 = Vec3.zero()
    ): void {
        this.particles = []
        for (let ix = 0; ix < countX; ix++) {
            for (let iy = 0; iy < countY; iy++) {
                for (let iz = 0; iz < countZ; iz++) {
                    this.particles.push(new Particle(new Vec3(
                        offset.x + ix * spacing,
                        offset.y + iy * spacing,
                        offset.z + iz * spacing
                    )))
                }
            }
        }
    }

    // ─── Gravité ───────────────────────────────────────────────

    updateGravity(rotationMatrix: number[]): void {
        const baseGravity = new Vec3(0, -9.81, 0)
        this.config.gravity = baseGravity.applyMatrix3(rotationMatrix)
    }

    // ─── Boucle principale ─────────────────────────────────────

    step(dt: number): void {
        this._integrateBallpit(dt)
        this._resolveParticleCollisions()
        this._resolveCollisions()
    }

    private _integrateBallpit(dt: number): void {
        const { damping, gravity, maxVelocity } = this.config
        const maxVelocitySq = maxVelocity * maxVelocity

        for (const p of this.particles) {
            p.velocity.x += gravity.x * dt
            p.velocity.y += gravity.y * dt
            p.velocity.z += gravity.z * dt

            p.velocity.x *= damping
            p.velocity.y *= damping
            p.velocity.z *= damping

            const v2 =
                p.velocity.x * p.velocity.x +
                p.velocity.y * p.velocity.y +
                p.velocity.z * p.velocity.z

            if (v2 > maxVelocitySq) {
                const scale = maxVelocity / Math.sqrt(v2)
                p.velocity.x *= scale
                p.velocity.y *= scale
                p.velocity.z *= scale
            }

            p.position.x += p.velocity.x * dt
            p.position.y += p.velocity.y * dt
            p.position.z += p.velocity.z * dt
        }
    }

    private _resolveParticleCollisions(): void {
        const { particleRadius, wallBounce } = this.config
        const diameter = particleRadius * 2
        const diameterSq = diameter * diameter

        for (let i = 0; i < this.particles.length; i++) {
            const a = this.particles[i]
            for (let j = i + 1; j < this.particles.length; j++) {
                const b = this.particles[j]

                const dx = b.position.x - a.position.x
                const dy = b.position.y - a.position.y
                const dz = b.position.z - a.position.z
                const distSq = dx * dx + dy * dy + dz * dz

                if (distSq >= diameterSq) continue

                const dist = Math.sqrt(Math.max(distSq, 1e-12))
                const nx = dx / dist
                const ny = dy / dist
                const nz = dz / dist

                const overlap = diameter - dist
                const correction = overlap * 0.5

                a.position.x -= nx * correction
                a.position.y -= ny * correction
                a.position.z -= nz * correction

                b.position.x += nx * correction
                b.position.y += ny * correction
                b.position.z += nz * correction

                const rvx = b.velocity.x - a.velocity.x
                const rvy = b.velocity.y - a.velocity.y
                const rvz = b.velocity.z - a.velocity.z
                const vn = rvx * nx + rvy * ny + rvz * nz

                if (vn >= 0) continue

                const impulse = -((1 + wallBounce) * vn) * 0.5

                a.velocity.x -= nx * impulse
                a.velocity.y -= ny * impulse
                a.velocity.z -= nz * impulse

                b.velocity.x += nx * impulse
                b.velocity.y += ny * impulse
                b.velocity.z += nz * impulse
            }
        }
    }

    // ─── Passe 4 : Collisions ──────────────────────────────────

    private _resolveCollisions(): void {
        if (!this.collider) return
        for (const p of this.particles) {
            this.collider.collide(p)
        }
    }
}