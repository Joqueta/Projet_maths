import * as THREE from 'three'

/**
 * ─────────────────────────────────────────────────────────────
 *  SCENE MANAGER
 * ─────────────────────────────────────────────────────────────
 *
 *  Responsabilité unique : setup et maintien de la scène Three.js.
 *  Ne connaît ni les particules, ni la physique.
 *
 *  Contient :
 *   - WebGLRenderer avec antialiasing + transparence
 *   - PerspectiveCamera
 *   - Lumières (ambient + point lights colorées)
 *   - Resize handler
 */
export class SceneManager {
    readonly renderer: THREE.WebGLRenderer
    readonly scene: THREE.Scene
    readonly camera: THREE.PerspectiveCamera

    constructor(canvas: HTMLCanvasElement) {
        // ─── Renderer ───────────────────────────────────────────
        this.renderer = new THREE.WebGLRenderer({
            canvas,
            antialias: true,
            alpha: true,
        })
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
        this.renderer.setSize(window.innerWidth, window.innerHeight)
        this.renderer.shadowMap.enabled = true
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping
        this.renderer.toneMappingExposure = 1.2

        // ─── Scène ──────────────────────────────────────────────
        this.scene = new THREE.Scene()
        this.scene.background = new THREE.Color(0x0a0a0f)
        this.scene.fog = new THREE.Fog(0x0a0a0f, 8, 20)

        // ─── Caméra ─────────────────────────────────────────────
        this.camera = new THREE.PerspectiveCamera(
            60,
            window.innerWidth / window.innerHeight,
            0.01,
            100
        )
        this.camera.position.set(0, 0.5, 4.5)
        this.camera.lookAt(0, 0, 0)

        // ─── Lumières ───────────────────────────────────────────
        this._setupLights()

        // ─── Resize ─────────────────────────────────────────────
        window.addEventListener('resize', () => this._onResize())
    }

    private _setupLights(): void {
        // Lumière ambiante douce
        const ambient = new THREE.AmbientLight(0x1a1a2e, 2.0)
        this.scene.add(ambient)

        // Point light principale — blanche chaude
        const main = new THREE.PointLight(0xffffff, 80, 20)
        main.position.set(3, 4, 3)
        main.castShadow = true
        main.shadow.mapSize.set(1024, 1024)
        this.scene.add(main)

        // Point light accent — bleu froid (donne le côté "eau")
        const fill = new THREE.PointLight(0x4488ff, 40, 15)
        fill.position.set(-3, 1, -2)
        this.scene.add(fill)

        // Rim light — violet subtil
        const rim = new THREE.PointLight(0x8844ff, 20, 10)
        rim.position.set(0, -2, 3)
        this.scene.add(rim)
    }

    private _onResize(): void {
        const w = window.innerWidth
        const h = window.innerHeight
        this.camera.aspect = w / h
        this.camera.updateProjectionMatrix()
        this.renderer.setSize(w, h)
    }

    render(): void {
        this.renderer.render(this.scene, this.camera)
    }

    dispose(): void {
        this.renderer.dispose()
        window.removeEventListener('resize', () => this._onResize())
    }
}