import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { FontLoader } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

// Spring easing: overshoots target then snaps back
function easeOutBack(x) {
  const c1 = 1.70158, c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

export default function App() {
  const mountRef = useRef(null)
  const r = useRef({
    scene: null, camera: null, renderer: null, controls: null,
    lights: [], nebula: null, letterItems: [], shockwaves: [], orbitRing: null,
  })
  const [name, setName] = useState('')
  const [phase, setPhase] = useState('input') // 'input' | 'loading' | 'show'
  const [flash, setFlash] = useState(false)

  // ── Build Three.js scene once ─────────────────────────────────────────────
  useEffect(() => {
    const mount = mountRef.current
    const s = r.current

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x010110)
    s.scene = scene

    const camera = new THREE.PerspectiveCamera(60, mount.clientWidth / mount.clientHeight, 0.1, 200)
    camera.position.set(0, 0, 14)
    s.camera = camera

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.4
    mount.appendChild(renderer.domElement)
    s.renderer = renderer

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.minDistance = 3
    controls.maxDistance = 50
    s.controls = controls

    // Ambient + 3 colored orbiting lights
    scene.add(new THREE.AmbientLight(0xffffff, 0.4))
    s.lights = [0xff00ff, 0x00ffff, 0xffaa00].map((color, i) => {
      const light = new THREE.PointLight(color, 250)
      light.userData.phase = (i * Math.PI * 2) / 3
      scene.add(light)
      return light
    })

    // Nebula / colored starfield
    const starCount = 2500
    const starGeo = new THREE.BufferGeometry()
    const starPos = new Float32Array(starCount * 3)
    const starCol = new Float32Array(starCount * 3)
    for (let i = 0; i < starCount; i++) {
      const dist = 25 + Math.random() * 75
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      starPos[i * 3]     = dist * Math.sin(phi) * Math.cos(theta)
      starPos[i * 3 + 1] = dist * Math.sin(phi) * Math.sin(theta)
      starPos[i * 3 + 2] = dist * Math.cos(phi)
      const c = new THREE.Color().setHSL(0.55 + Math.random() * 0.45, 1, 0.75)
      starCol[i * 3] = c.r; starCol[i * 3 + 1] = c.g; starCol[i * 3 + 2] = c.b
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    starGeo.setAttribute('color',    new THREE.BufferAttribute(starCol, 3))
    const nebula = new THREE.Points(starGeo, new THREE.PointsMaterial({
      size: 0.12, vertexColors: true, transparent: true, opacity: 0.85,
    }))
    scene.add(nebula)
    s.nebula = nebula

    // ── Animation loop ────────────────────────────────────────────────────
    let animId
    const clock = new THREE.Clock()

    const animate = () => {
      animId = requestAnimationFrame(animate)
      const t = clock.getElapsedTime()
      const { scene, controls, renderer, camera } = r.current

      // Slowly rotate nebula
      r.current.nebula.rotation.y = t * 0.018
      r.current.nebula.rotation.x = Math.sin(t * 0.004) * 0.08

      // Orbit lights around the scene
      r.current.lights.forEach((light, i) => {
        const angle = t * 0.55 + light.userData.phase
        light.position.set(
          Math.cos(angle) * 11,
          Math.sin(t * 0.35 + i * 2) * 5,
          Math.sin(angle) * 11
        )
        light.intensity = 200 + Math.sin(t * 1.8 + i) * 80
      })

      // Fly letters in + float after landing
      r.current.letterItems.forEach((item, i) => {
        if (!item.settled) {
          item.p = Math.min(1, item.p + 0.022)
          if (item.p > 0) {
            const ep = easeOutBack(item.p)
            item.mesh.position.lerpVectors(item.startPos, item.targetPos, ep)
            item.mesh.rotation.x = item.sr.x * (1 - item.p)
            item.mesh.rotation.y = item.sr.y * (1 - item.p)
            item.mesh.rotation.z = item.sr.z * (1 - item.p)
          }
          if (item.p >= 1) {
            item.settled = true
            item.mesh.rotation.set(0, 0, 0)
          }
        } else {
          // Gentle floating
          item.mesh.position.y = item.targetPos.y + Math.sin(t * 0.85 + i * 0.65) * 0.2
          item.mesh.rotation.y = Math.sin(t * 0.38 + i * 0.55) * 0.1
        }
        // Rainbow hue cycle per letter
        const hue = (t * 0.12 + i * 0.13) % 1
        item.mesh.material.color.setHSL(hue, 1, 0.62)
        item.mesh.material.emissive.setHSL(hue, 1, 0.18)
      })

      // Expand + fade shockwave rings
      for (let i = r.current.shockwaves.length - 1; i >= 0; i--) {
        const sw = r.current.shockwaves[i]
        sw.p += 0.016
        sw.mesh.scale.setScalar(1 + sw.p * 12)
        sw.mesh.material.opacity = Math.max(0, 1 - sw.p)
        if (sw.p >= 1) {
          scene.remove(sw.mesh)
          sw.mesh.geometry.dispose()
          r.current.shockwaves.splice(i, 1)
        }
      }

      // Spin orbit particle ring
      if (r.current.orbitRing) {
        r.current.orbitRing.rotation.y = t * 0.45
        r.current.orbitRing.rotation.z = t * 0.12
      }

      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const onResize = () => {
      camera.aspect = mount.clientWidth / mount.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(mount.clientWidth, mount.clientHeight)
    }
    window.addEventListener('resize', onResize)

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('resize', onResize)
      if (mount.contains(renderer.domElement)) mount.removeChild(renderer.domElement)
      renderer.dispose()
    }
  }, [])

  // ── Build 3D letters ─────────────────────────────────────────────────────
  const buildName = (inputName) => {
    const { scene } = r.current

    // Remove previous letters + ring
    r.current.letterItems.forEach(item => {
      scene.remove(item.mesh)
      item.mesh.geometry.dispose()
      item.mesh.material.dispose()
    })
    r.current.letterItems = []
    if (r.current.orbitRing) { scene.remove(r.current.orbitRing); r.current.orbitRing = null }

    setPhase('loading')

    const loader = new FontLoader()
    loader.load('https://threejs.org/examples/fonts/helvetiker_bold.typeface.json', (font) => {
      const chars = inputName.toUpperCase().split('').filter(c => c !== ' ')
      const SIZE = 1.3, DEPTH = 0.42, GAP = 0.12

      const fontOpts = (extra = {}) => ({
        font, size: SIZE, depth: DEPTH, curveSegments: 12,
        bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.04, bevelSegments: 8,
        ...extra,
      })

      // Measure each character width first
      const charData = chars.map(char => {
        const geo = new TextGeometry(char, fontOpts())
        geo.computeBoundingBox()
        const w = geo.boundingBox.max.x - geo.boundingBox.min.x
        const h = geo.boundingBox.max.y - geo.boundingBox.min.y
        geo.dispose()
        return { char, w, h }
      })

      const totalWidth = charData.reduce((sum, d) => sum + d.w, 0) + GAP * (chars.length - 1)
      let xCursor = -totalWidth / 2

      charData.forEach((d, i) => {
        const geo = new TextGeometry(d.char, fontOpts())
        geo.computeBoundingBox()
        geo.translate(-d.w / 2, -d.h / 2, -DEPTH / 2) // center each letter

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color().setHSL(i / charData.length, 1, 0.62),
          metalness: 0.9, roughness: 0.08,
          emissive: new THREE.Color().setHSL(i / charData.length, 1, 0.18),
          emissiveIntensity: 0.9,
        })

        const mesh = new THREE.Mesh(geo, mat)

        // Final resting position
        const targetPos = new THREE.Vector3(xCursor + d.w / 2, 0, 0)

        // Random launch position far away in 3D space
        const startPos = new THREE.Vector3(
          (Math.random() - 0.5) * 50,
          (Math.random() - 0.5) * 35,
          (Math.random() - 0.5) * 35,
        )
        // Random start rotation (wild spin)
        const sr = new THREE.Vector3(
          Math.random() * Math.PI * 6,
          Math.random() * Math.PI * 6,
          Math.random() * Math.PI * 6,
        )

        mesh.position.copy(startPos)
        scene.add(mesh)

        // Negative p = staggered delay before letter starts moving
        r.current.letterItems.push({
          mesh, startPos: startPos.clone(), targetPos, sr,
          p: -i * 0.18, settled: false,
        })

        xCursor += d.w + GAP
      })

      // Shockwave rings (4 colors, staggered)
      ;[0x00ffff, 0xff00ff, 0xffff00, 0x00ff88].forEach((color, i) => {
        setTimeout(() => {
          const geo = new THREE.TorusGeometry(0.6, 0.05, 8, 80)
          const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, side: THREE.DoubleSide })
          const mesh = new THREE.Mesh(geo, mat)
          mesh.rotation.x = Math.random() * Math.PI
          mesh.rotation.y = Math.random() * Math.PI
          scene.add(mesh)
          r.current.shockwaves.push({ mesh, p: 0 })
        }, i * 120)
      })

      // Rainbow orbit ring around the name
      const rCount = 500
      const rGeo = new THREE.BufferGeometry()
      const rPos = new Float32Array(rCount * 3)
      const rCol = new Float32Array(rCount * 3)
      const radius = totalWidth / 2 + 2.5
      for (let i = 0; i < rCount; i++) {
        const angle = (i / rCount) * Math.PI * 2
        const r2 = radius + (Math.random() - 0.5) * 2
        rPos[i * 3]     = Math.cos(angle) * r2
        rPos[i * 3 + 1] = (Math.random() - 0.5) * 1.5
        rPos[i * 3 + 2] = Math.sin(angle) * r2
        const c = new THREE.Color().setHSL(i / rCount, 1, 0.7)
        rCol[i * 3] = c.r; rCol[i * 3 + 1] = c.g; rCol[i * 3 + 2] = c.b
      }
      rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3))
      rGeo.setAttribute('color',    new THREE.BufferAttribute(rCol, 3))
      const ring = new THREE.Points(rGeo, new THREE.PointsMaterial({ size: 0.14, vertexColors: true }))
      scene.add(ring)
      r.current.orbitRing = ring

      setPhase('show')
    })
  }

  const handleSubmit = () => {
    if (!name.trim()) return
    setFlash(true)
    setTimeout(() => setFlash(false), 500)
    setTimeout(() => buildName(name), 100)
  }

  const handleReset = () => {
    const { scene } = r.current
    r.current.letterItems.forEach(item => {
      scene.remove(item.mesh)
      item.mesh.geometry.dispose()
      item.mesh.material.dispose()
    })
    r.current.letterItems = []
    if (r.current.orbitRing) { scene.remove(r.current.orbitRing); r.current.orbitRing = null }
    setName('')
    setPhase('input')
  }

  // ── UI ────────────────────────────────────────────────────────────────────
  return (
    <div style={{ width: '100vw', height: '100vh', position: 'relative', overflow: 'hidden', background: '#010110' }}>

      {/* Three.js canvas */}
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />

      {/* Flash overlay */}
      <div style={{
        position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 20,
        background: 'radial-gradient(circle at 50% 50%, white 0%, #a78bfa 40%, transparent 70%)',
        opacity: flash ? 1 : 0,
        transition: flash ? 'none' : 'opacity 0.5s ease-out',
      }} />

      {/* Input card */}
      {phase === 'input' && (
        <div style={{
          position: 'absolute', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 5,
        }}>
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '20px',
            background: 'rgba(1,1,24,0.88)', backdropFilter: 'blur(24px)',
            padding: '48px 56px', borderRadius: '24px',
            border: '1px solid rgba(167,139,250,0.35)',
            boxShadow: '0 0 80px rgba(139,92,246,0.2), 0 0 160px rgba(139,92,246,0.08)',
          }}>
            <span style={{ fontSize: '3rem' }}>🌌</span>
            <h1 style={{
              margin: 0, fontFamily: 'system-ui, sans-serif',
              fontSize: '1.7rem', fontWeight: 800, letterSpacing: '0.15em',
              background: 'linear-gradient(135deg, #a78bfa, #67e8f9, #f9a8d4)',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
            }}>
              YOUR NAME IN 3D
            </h1>
            <p style={{
              margin: 0, color: 'rgba(200,180,255,0.45)',
              fontFamily: 'system-ui, sans-serif', fontSize: '0.85rem',
            }}>
              Watch it explode into existence
            </p>
            <input
              value={name}
              onChange={e => setName(e.target.value.slice(0, 10))}
              onKeyDown={e => e.key === 'Enter' && handleSubmit()}
              placeholder="Your name..."
              autoFocus
              style={{
                padding: '15px 28px', fontSize: '1.4rem',
                borderRadius: '12px', border: '2px solid rgba(167,139,250,0.45)',
                background: 'rgba(255,255,255,0.04)', color: '#fff',
                outline: 'none', textAlign: 'center',
                fontFamily: 'system-ui, sans-serif', width: '260px',
                letterSpacing: '0.22em',
              }}
              onFocus={e  => (e.target.style.borderColor = 'rgba(167,139,250,0.9)')}
              onBlur={e   => (e.target.style.borderColor = 'rgba(167,139,250,0.45)')}
            />
            <button
              onClick={handleSubmit}
              style={{
                padding: '15px 52px', fontSize: '1rem', fontWeight: 800,
                background: 'linear-gradient(135deg, #7c3aed 0%, #0891b2 50%, #be185d 100%)',
                color: '#fff', border: 'none', borderRadius: '12px', cursor: 'pointer',
                fontFamily: 'system-ui, sans-serif', letterSpacing: '0.12em',
                boxShadow: '0 0 40px rgba(124,58,237,0.55)',
                transition: 'transform 0.15s, box-shadow 0.15s',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.transform = 'scale(1.06)'
                e.currentTarget.style.boxShadow = '0 0 70px rgba(124,58,237,0.85)'
              }}
              onMouseLeave={e => {
                e.currentTarget.style.transform = 'scale(1)'
                e.currentTarget.style.boxShadow = '0 0 40px rgba(124,58,237,0.55)'
              }}
            >
              ✦ REVEAL ✦
            </button>
          </div>
        </div>
      )}

      {/* Materializing text */}
      {phase === 'loading' && (
        <div style={{
          position: 'absolute', bottom: '44px', left: '50%',
          transform: 'translateX(-50%)', zIndex: 5,
          color: 'rgba(167,139,250,0.8)',
          fontFamily: 'system-ui, sans-serif', fontSize: '0.85rem', letterSpacing: '0.28em',
        }}>
          ◈ MATERIALIZING...
        </div>
      )}

      {/* Show state */}
      {phase === 'show' && (
        <>
          <div style={{
            position: 'absolute', top: '28px', left: '50%',
            transform: 'translateX(-50%)', zIndex: 5,
            color: 'rgba(200,180,255,0.4)',
            fontFamily: 'system-ui, sans-serif', fontSize: '0.78rem', letterSpacing: '0.18em',
            background: 'rgba(1,1,24,0.5)', backdropFilter: 'blur(10px)',
            padding: '8px 20px', borderRadius: '20px',
            border: '1px solid rgba(167,139,250,0.15)',
          }}>
            DRAG TO ORBIT &nbsp;·&nbsp; SCROLL TO ZOOM
          </div>
          <button
            onClick={handleReset}
            style={{
              position: 'absolute', bottom: '40px', left: '50%',
              transform: 'translateX(-50%)', zIndex: 5,
              padding: '12px 32px',
              background: 'rgba(124,58,237,0.12)', backdropFilter: 'blur(12px)',
              border: '1px solid rgba(167,139,250,0.35)',
              color: 'rgba(200,180,255,0.75)', borderRadius: '10px', cursor: 'pointer',
              fontFamily: 'system-ui, sans-serif', fontSize: '0.85rem', letterSpacing: '0.1em',
            }}
          >
            ← TRY ANOTHER NAME
          </button>
        </>
      )}
    </div>
  )
}