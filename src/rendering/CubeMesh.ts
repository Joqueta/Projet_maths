import * as THREE from 'three'

/**
 * ─────────────────────────────────────────────────────────────
 *  CUBE MESH
 * ─────────────────────────────────────────────────────────────
 *
 *  Représentation visuelle du contenant cube.
 *  Deux couches superposées :
 *
 *  1. Faces semi-transparentes  → donne le volume, laisse voir l'intérieur
 *  2. Wireframe lumineux        → edges bien définis, look "cristal"
 *
 *  La taille doit correspondre exactement au CubeCollider (size = 2.0).
 *
 *  Ce mesh est aussi le pivot de rotation :
 *  quand l'user tourne la forme, on rotate ce groupe,
 *  et on en déduit la nouvelle matrice de gravité pour le moteur SPH.
 */
export class CubeMesh {
    readonly group: THREE.Group   // pivot de rotation — exposé au monde extérieur

    private faceMesh: THREE.Mesh
    private wireMesh: THREE.LineSegments

    constructor(scene: THREE.Scene, size: number = 2.0) {
        this.group = new THREE.Group()

        const geo = new THREE.BoxGeometry(size, size, size)

        // ─── Faces transparentes ─────────────────────────────────
        const faceMat = new THREE.MeshPhysicalMaterial({
            color: 0x88bbff,
            emissive: 0x001133,
            emissiveIntensity: 0.1,
            metalness: 0.1,
            roughness: 0.0,
            transmission: 0.92,
            thickness: 0.1,
            transparent: true,
            opacity: 0.15,
            side: THREE.BackSide,     // rendu depuis l'intérieur → pas de z-fighting
            depthWrite: false,
        })

        this.faceMesh = new THREE.Mesh(geo, faceMat)
        this.group.add(this.faceMesh)

        // ─── Wireframe ───────────────────────────────────────────
        const edgesGeo = new THREE.EdgesGeometry(geo)
        const wireMat = new THREE.LineBasicMaterial({
            color: 0x4499ff,
            transparent: true,
            opacity: 0.6,
        })

        this.wireMesh = new THREE.LineSegments(edgesGeo, wireMat)
        this.group.add(this.wireMesh)

        scene.add(this.group)
    }

    /**
     * Extrait la matrice de rotation 3x3 du groupe (row-major, 9 floats).
     * Passée au SPHEngine.updateGravity() pour recalculer g.
     *
     * On inverse la matrice : si le cube est tourné de +θ,
     * la gravité dans le repère local est tournée de -θ.
     */
    getRotationMatrix3(): number[] {
        const m = new THREE.Matrix4()
        m.extractRotation(this.group.matrixWorld)

        // Inverser la rotation (= transposée pour une matrice ortho)
        const inv = new THREE.Matrix4().copy(m).invert()
        const e = inv.elements  // column-major dans Three.js

        // Convertir en row-major 3x3
        return [
            e[0], e[4], e[8],
            e[1], e[5], e[9],
            e[2], e[6], e[10],
        ]
    }

    /**
     * Retourne la rotation monde du cube en matrice 3x3 row-major.
     * Utilisé par le collider orienté pour convertir les particules.
     */
    getWorldRotationMatrix3(): number[] {
        const m = new THREE.Matrix4()
        m.extractRotation(this.group.matrixWorld)
        const e = m.elements

        return [
            e[0], e[4], e[8],
            e[1], e[5], e[9],
            e[2], e[6], e[10],
        ]
    }

    /**
     * Pulse subtile du wireframe — optionnel, appelé depuis la boucle
     */
    pulse(time: number): void {
        const mat = this.wireMesh.material as THREE.LineBasicMaterial
        mat.opacity = 0.4 + 0.2 * Math.sin(time * 2)
    }

    dispose(): void {
        this.faceMesh.geometry.dispose()
            ; (this.faceMesh.material as THREE.Material).dispose()
        this.wireMesh.geometry.dispose()
            ; (this.wireMesh.material as THREE.Material).dispose()
    }
}