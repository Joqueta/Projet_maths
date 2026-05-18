import * as THREE from 'three'

/**
 * ─────────────────────────────────────────────────────────────
 *  ARCBALL CONTROLLER
 * ─────────────────────────────────────────────────────────────
 *
 *  Rotation intuitive d'un objet 3D par drag souris / tactile.
 *
 *  Principe — Arcball :
 *  ────────────────────
 *  On mappe les coordonnées 2D de la souris sur une sphère
 *  virtuelle de rayon 1 centrée sur l'objet.
 *  Le drag entre deux points de cette sphère définit un axe
 *  et un angle de rotation → quaternion delta.
 *
 *    v1 = projectOnSphere(posSourisPrecedente)
 *    v2 = projectOnSphere(posSourisCourante)
 *    q  = quaternionFromTwoVectors(v1, v2)
 *    objectQuaternion = q * objectQuaternion
 *
 *  Inertie :
 *  ─────────
 *  Au mouseup, on mémorise le dernier delta de quaternion.
 *  À chaque frame on l'applique en le dampant progressivement :
 *    qDelta = slerp(qDelta, identity, damping)
 *
 *  Tactile :
 *  ─────────
 *  Support touch avec le même algorithme (1 doigt = drag).
 */

const _v1 = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _qDelta = new THREE.Quaternion()
const _qTemp = new THREE.Quaternion()
const _qIdent = new THREE.Quaternion() // identité (0,0,0,1)

export class ArcballController {
    private target: THREE.Object3D
    private canvas: HTMLCanvasElement

    private isDragging = false
    private prevMouse = new THREE.Vector2()
    private currMouse = new THREE.Vector2()

    // Quaternion du delta de rotation de la dernière frame
    // Conservé pour l'inertie après mouseup
    private inertiaDelta = new THREE.Quaternion()
    private hasInertia = false

    // Paramètres
    readonly speed: number   // sensibilité du drag
    readonly damping: number   // friction inertie (0 = aucun, 1 = stop immédiat)

    // Callback appelé à chaque changement de rotation
    onRotate?: () => void

    constructor(
        target: THREE.Object3D,
        canvas: HTMLCanvasElement,
        speed: number = 1.8,
        damping: number = 0.05
    ) {
        this.target = target
        this.canvas = canvas
        this.speed = speed
        this.damping = damping

        this._bindEvents()
    }

    // ─── Projection sur sphère unitaire ─────────────────────────

    /**
     * Projette des coordonnées normalisées [-1, 1] sur la sphère
     * virtuelle de l'arcball.
     *
     * Si le point est dans le cercle unité → on est sur la sphère
     * Sinon → on est sur le plan tangent (rotation en toupie)
     */
    private _projectOnSphere(nx: number, ny: number, out: THREE.Vector3): void {
        const r2 = nx * nx + ny * ny
        if (r2 <= 1.0) {
            // Point sur la sphère
            out.set(nx, ny, Math.sqrt(1.0 - r2))
        } else {
            // Point hors sphère : projection sur le plan tangent
            const r = Math.sqrt(r2)
            out.set(nx / r, ny / r, 0)
        }
        out.normalize()
    }

    // ─── Calcul de la rotation delta ────────────────────────────

    private _applyDrag(prev: THREE.Vector2, curr: THREE.Vector2): void {
        const w = this.canvas.clientWidth
        const h = this.canvas.clientHeight

        // Normalisation en [-1, 1] avec aspect ratio
        const nx1 = (prev.x / w) * 2 - 1
        const ny1 = -((prev.y / h) * 2 - 1)
        const nx2 = (curr.x / w) * 2 - 1
        const ny2 = -((curr.y / h) * 2 - 1)

        this._projectOnSphere(nx1, ny1, _v1)
        this._projectOnSphere(nx2, ny2, _v2)

        // Quaternion entre v1 et v2 :
        // axe  = cross(v1, v2)
        // cos θ = dot(v1, v2)
        _qDelta.setFromUnitVectors(_v1, _v2)

        // Mise à l'échelle par la vitesse (slerp vers identité si speed < 1)
        _qTemp.slerpQuaternions(_qIdent, _qDelta, this.speed)

        // Composition : nouvelle rotation = delta * ancienne rotation
        this.target.quaternion.premultiply(_qTemp)

        // Mémorise pour inertie
        this.inertiaDelta.copy(_qTemp)
        this.hasInertia = true

        this.onRotate?.()
    }

    // ─── Mise à jour inertie (appelée chaque frame) ──────────────

    /**
     * À appeler dans la boucle requestAnimationFrame.
     * Applique et amortit l'inertie de rotation.
     */
    update(): void {
        if (this.isDragging || !this.hasInertia) return

        // Applique le delta mémorisé
        this.target.quaternion.premultiply(this.inertiaDelta)

        // Amortit vers l'identité
        this.inertiaDelta.slerp(_qIdent, this.damping)

        // Arrêt quand le delta est quasi nul
        const w = this.inertiaDelta.w
        if (w > 0.9999) {
            this.inertiaDelta.identity()
            this.hasInertia = false
        }

        this.onRotate?.()
    }

    // ─── Event listeners ─────────────────────────────────────────

    private _bindEvents(): void {
        // Mouse
        this.canvas.addEventListener('mousedown', this._onMouseDown)
        window.addEventListener('mousemove', this._onMouseMove)
        window.addEventListener('mouseup', this._onMouseUp)

        // Touch
        this.canvas.addEventListener('touchstart', this._onTouchStart, { passive: true })
        this.canvas.addEventListener('touchmove', this._onTouchMove, { passive: false })
        this.canvas.addEventListener('touchend', this._onTouchEnd)

        // Curseur
        this.canvas.style.cursor = 'grab'
    }

    private _onMouseDown = (e: MouseEvent): void => {
        this.isDragging = true
        this.prevMouse.set(e.clientX, e.clientY)
        this.canvas.style.cursor = 'grabbing'
    }

    private _onMouseMove = (e: MouseEvent): void => {
        if (!this.isDragging) return
        this.currMouse.set(e.clientX, e.clientY)
        this._applyDrag(this.prevMouse, this.currMouse)
        this.prevMouse.copy(this.currMouse)
    }

    private _onMouseUp = (): void => {
        this.isDragging = false
        this.canvas.style.cursor = 'grab'
    }

    private _onTouchStart = (e: TouchEvent): void => {
        if (e.touches.length !== 1) return
        this.isDragging = true
        this.prevMouse.set(e.touches[0].clientX, e.touches[0].clientY)
    }

    private _onTouchMove = (e: TouchEvent): void => {
        if (!this.isDragging || e.touches.length !== 1) return
        e.preventDefault()
        this.currMouse.set(e.touches[0].clientX, e.touches[0].clientY)
        this._applyDrag(this.prevMouse, this.currMouse)
        this.prevMouse.copy(this.currMouse)
    }

    private _onTouchEnd = (): void => {
        this.isDragging = false
    }

    dispose(): void {
        this.canvas.removeEventListener('mousedown', this._onMouseDown)
        window.removeEventListener('mousemove', this._onMouseMove)
        window.removeEventListener('mouseup', this._onMouseUp)
        this.canvas.removeEventListener('touchstart', this._onTouchStart)
        this.canvas.removeEventListener('touchmove', this._onTouchMove)
        this.canvas.removeEventListener('touchend', this._onTouchEnd)
    }
}