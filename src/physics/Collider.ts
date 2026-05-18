import { Vec3 } from '../utils/Vec3'
import { Particle } from './Particle'

/**
 * ─────────────────────────────────────────────────────────────
 *  INTERFACE COLLIDER
 * ─────────────────────────────────────────────────────────────
 *
 * Chaque forme implémente cette interface.
 * Le SPHEngine appellera collide() sur chaque particule après
 * l'intégration, sans avoir besoin de connaître la forme.
 *
 * Extensible : Sphere, Cylinder, etc. suivront la même interface.
 */
export interface Collider {
    /**
     * Applique la contrainte de collision sur une particule.
     * Modifie position et velocité directement (in-place).
     */
    collide(particle: Particle): void
}

// ─────────────────────────────────────────────────────────────
//  CUBE COLLIDER (AABB — Axis-Aligned Bounding Box)
// ─────────────────────────────────────────────────────────────
//
//  Le cube est centré en (0,0,0), de demi-taille `halfSize`.
//  Une particule est à l'intérieur si :
//    |x| ≤ halfSize  ET  |y| ≤ halfSize  ET  |z| ≤ halfSize
//
//  Quand elle sort d'une face, on la ramène à la surface
//  et on reflète sa vélocité selon la normale de cette face :
//
//    v' = v - (1 + e) · (v · n̂) · n̂
//
//  avec e = coefficient de restitution (0.2 → fluide amorti)

export class CubeCollider implements Collider {
    readonly halfSize: number
    readonly restitution: number  // e : 0 = absorbant, 1 = élastique parfait
    readonly friction: number     // amortissement tangentiel au rebond
    readonly particleRadius: number

    private rotationMatrixWorld: number[] = [
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
    ]

    private inverseRotationMatrixWorld: number[] = [
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
    ]

    private angularVelocity = Vec3.zero()

    constructor(
        size: number = 2.0,
        restitution: number = 0.2,
        friction: number = 0.1,
        particleRadius: number = 0.05
    ) {
        this.halfSize = size / 2
        this.restitution = restitution
        this.friction = friction
        this.particleRadius = particleRadius
    }

    setTransform(rotationMatrixWorld: number[], angularVelocity: Vec3): void {
        const r = this.rotationMatrixWorld
        for (let i = 0; i < 9; i++) {
            r[i] = rotationMatrixWorld[i]
        }

        const inv = this.inverseRotationMatrixWorld
        inv[0] = r[0]
        inv[1] = r[3]
        inv[2] = r[6]
        inv[3] = r[1]
        inv[4] = r[4]
        inv[5] = r[7]
        inv[6] = r[2]
        inv[7] = r[5]
        inv[8] = r[8]

        this.angularVelocity.x = angularVelocity.x
        this.angularVelocity.y = angularVelocity.y
        this.angularVelocity.z = angularVelocity.z
    }

    collide(p: Particle): void {
        const h = Math.max(this.halfSize - this.particleRadius, 0)

        const px = p.position.x
        const py = p.position.y
        const pz = p.position.z

        const omegaX = this.angularVelocity.x
        const omegaY = this.angularVelocity.y
        const omegaZ = this.angularVelocity.z

        const wallVelX = omegaY * pz - omegaZ * py
        const wallVelY = omegaZ * px - omegaX * pz
        const wallVelZ = omegaX * py - omegaY * px

        const relVelX = p.velocity.x - wallVelX
        const relVelY = p.velocity.y - wallVelY
        const relVelZ = p.velocity.z - wallVelZ

        const inv = this.inverseRotationMatrixWorld
        const localX = inv[0] * px + inv[1] * py + inv[2] * pz
        const localY = inv[3] * px + inv[4] * py + inv[5] * pz
        const localZ = inv[6] * px + inv[7] * py + inv[8] * pz

        let vx = inv[0] * relVelX + inv[1] * relVelY + inv[2] * relVelZ
        let vy = inv[3] * relVelX + inv[4] * relVelY + inv[5] * relVelZ
        let vz = inv[6] * relVelX + inv[7] * relVelY + inv[8] * relVelZ

        // On traite chaque axe indépendamment
        // Axes : X=0, Y=1, Z=2
        const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z']
        const localPos: Record<'x' | 'y' | 'z', number> = {
            x: localX,
            y: localY,
            z: localZ,
        }
        const localVel: Record<'x' | 'y' | 'z', number> = {
            x: vx,
            y: vy,
            z: vz,
        }

        for (const axis of axes) {
            const pos = localPos[axis]
            const vel = localVel[axis]

            if (pos > h) {
                // ── Sortie par la face + (normale = -axis) ──
                localPos[axis] = h
                if (vel > 0) {
                    localVel[axis] = -vel * this.restitution
                    this._applyFriction(localVel, axis)
                }
            } else if (pos < -h) {
                // ── Sortie par la face - (normale = +axis) ──
                localPos[axis] = -h
                if (vel < 0) {
                    localVel[axis] = -vel * this.restitution
                    this._applyFriction(localVel, axis)
                }
            }
        }

        const r = this.rotationMatrixWorld
        const worldX = r[0] * localPos.x + r[1] * localPos.y + r[2] * localPos.z
        const worldY = r[3] * localPos.x + r[4] * localPos.y + r[5] * localPos.z
        const worldZ = r[6] * localPos.x + r[7] * localPos.y + r[8] * localPos.z

        const relWorldX = r[0] * localVel.x + r[1] * localVel.y + r[2] * localVel.z
        const relWorldY = r[3] * localVel.x + r[4] * localVel.y + r[5] * localVel.z
        const relWorldZ = r[6] * localVel.x + r[7] * localVel.y + r[8] * localVel.z

        const newWallVelX = omegaY * worldZ - omegaZ * worldY
        const newWallVelY = omegaZ * worldX - omegaX * worldZ
        const newWallVelZ = omegaX * worldY - omegaY * worldX

        p.position.x = worldX
        p.position.y = worldY
        p.position.z = worldZ

        p.velocity.x = relWorldX + newWallVelX
        p.velocity.y = relWorldY + newWallVelY
        p.velocity.z = relWorldZ + newWallVelZ
    }

    /**
     * Friction tangentielle : réduit les composantes de vélocité
     * parallèles à la paroi touchée (ralentit le glissement)
     */
    private _applyFriction(
        velocity: Record<'x' | 'y' | 'z', number>,
        normalAxis: 'x' | 'y' | 'z'
    ): void {
        const tangents: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'].filter(
            a => a !== normalAxis
        ) as Array<'x' | 'y' | 'z'>

        for (const t of tangents) {
            velocity[t] *= (1 - this.friction)
        }
    }

    /**
     * Retourne true si la position est strictement dans le cube.
     * Utile pour l'initialisation des particules.
     */
    contains(pos: Vec3): boolean {
        const h = this.halfSize
        return (
            Math.abs(pos.x) <= h &&
            Math.abs(pos.y) <= h &&
            Math.abs(pos.z) <= h
        )
    }

    /**
     * Retourne la normale de la face la plus proche d'un point,
     * orientée vers l'intérieur. Utile pour le debug / rendu.
     */
    closestNormal(pos: Vec3): Vec3 {
        const h = this.halfSize
        const dx = h - Math.abs(pos.x)
        const dy = h - Math.abs(pos.y)
        const dz = h - Math.abs(pos.z)

        if (dx <= dy && dx <= dz) {
            return new Vec3(pos.x > 0 ? -1 : 1, 0, 0)
        } else if (dy <= dz) {
            return new Vec3(0, pos.y > 0 ? -1 : 1, 0)
        } else {
            return new Vec3(0, 0, pos.z > 0 ? -1 : 1)
        }
    }
}