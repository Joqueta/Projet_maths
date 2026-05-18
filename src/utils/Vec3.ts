export class Vec3 {
    constructor(
        public x: number = 0,
        public y: number = 0,
        public z: number = 0
    ) { }

    clone(): Vec3 {
        return new Vec3(this.x, this.y, this.z)
    }

    add(v: Vec3): Vec3 {
        return new Vec3(this.x + v.x, this.y + v.y, this.z + v.z)
    }

    sub(v: Vec3): Vec3 {
        return new Vec3(this.x - v.x, this.y - v.y, this.z - v.z)
    }

    scale(s: number): Vec3 {
        return new Vec3(this.x * s, this.y * s, this.z * s)
    }

    addInPlace(v: Vec3): void {
        this.x += v.x
        this.y += v.y
        this.z += v.z
    }

    scaleInPlace(s: number): void {
        this.x *= s
        this.y *= s
        this.z *= s
    }

    length(): number {
        return Math.sqrt(this.x ** 2 + this.y ** 2 + this.z ** 2)
    }

    lengthSq(): number {
        return this.x ** 2 + this.y ** 2 + this.z ** 2
    }

    normalize(): Vec3 {
        const len = this.length()
        if (len === 0) return new Vec3()
        return this.scale(1 / len)
    }

    dot(v: Vec3): number {
        return this.x * v.x + this.y * v.y + this.z * v.z
    }

    /**
     * Applique une matrice de rotation 3x3 (row-major, flat array de 9 éléments)
     * Utilisé pour faire pivoter le vecteur gravité quand on tourne la forme
     */
    applyMatrix3(m: number[]): Vec3 {
        return new Vec3(
            m[0] * this.x + m[1] * this.y + m[2] * this.z,
            m[3] * this.x + m[4] * this.y + m[5] * this.z,
            m[6] * this.x + m[7] * this.y + m[8] * this.z
        )
    }

    static zero(): Vec3 {
        return new Vec3(0, 0, 0)
    }
}