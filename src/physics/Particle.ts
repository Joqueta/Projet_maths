import { Vec3 } from '../utils/Vec3'

let _idCounter = 0

export class Particle {
    readonly id: number

    position: Vec3
    velocity: Vec3
    force: Vec3

    density: number = 0
    pressure: number = 0

    // Masse de chaque particule — identique pour toutes dans ce modèle
    readonly mass: number

    constructor(position: Vec3, mass: number = 1.0) {
        this.id = _idCounter++
        this.position = position.clone()
        this.velocity = Vec3.zero()
        this.force = Vec3.zero()
        this.mass = mass
    }

    /**
     * Réinitialise les forces accumulées avant chaque frame
     */
    resetForce(): void {
        this.force = Vec3.zero()
    }

    /**
     * Snapshot de l'état courant (utile pour debug / visualisation)
     */
    snapshot() {
        return {
            id: this.id,
            position: { x: this.position.x, y: this.position.y, z: this.position.z },
            velocity: { x: this.velocity.x, y: this.velocity.y, z: this.velocity.z },
            density: this.density,
            pressure: this.pressure,
        }
    }
}