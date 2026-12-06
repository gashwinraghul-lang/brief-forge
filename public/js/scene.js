/**
 * Three.js r128 animated background: translucent glowing spheres and ribbons
 * in vermillion, prussian, and black cherry with gentle mouse parallax.
 * Respects prefers-reduced-motion, reduces particles on mobile, pauses when hidden.
 */
export function initScene(canvas) {
  if (!canvas) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion || typeof window.THREE === 'undefined') {
    canvas.style.display = 'none';
    return;
  }

  const THREE = window.THREE;
  const isMobile = window.innerWidth < 768;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !isMobile });
  } catch {
    canvas.style.display = 'none';
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.z = 18;

  const group = new THREE.Group();
  scene.add(group);

  const palette = [0xe34234, 0x003153, 0x6b1438, 0xf4e3c1];
  const sphereCount = isMobile ? 10 : 22;
  const spheres = [];

  const sphereGeo = new THREE.SphereGeometry(1, isMobile ? 12 : 20, isMobile ? 12 : 20);

  for (let i = 0; i < sphereCount; i++) {
    const color = palette[i % palette.length];
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: i % 4 === 3 ? 0.12 : 0.22,
    });
    const mesh = new THREE.Mesh(sphereGeo, mat);
    const scale = 0.4 + Math.random() * 1.4;
    mesh.scale.setScalar(scale);
    mesh.position.set(
      (Math.random() - 0.5) * 26,
      (Math.random() - 0.5) * 16,
      (Math.random() - 0.5) * 10
    );
    mesh.userData = {
      baseX: mesh.position.x,
      baseY: mesh.position.y,
      speed: 0.15 + Math.random() * 0.25,
      phase: Math.random() * Math.PI * 2,
    };
    group.add(mesh);
    spheres.push(mesh);
  }

  // Translucent ribbons (torus knots / curves)
  const ribbonCount = isMobile ? 2 : 4;
  const ribbons = [];
  for (let i = 0; i < ribbonCount; i++) {
    const geo = new THREE.TorusKnotGeometry(3.2 + i * 0.9, 0.06, isMobile ? 48 : 84, 8, 2, 3);
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 === 0 ? 0xe34234 : 0x003153,
      transparent: true,
      opacity: 0.16,
      wireframe: false,
    });
    const ribbon = new THREE.Mesh(geo, mat);
    ribbon.position.set((i - 1.5) * 4.5, (i % 2 === 0 ? 1 : -1) * 2.2, -4 - i * 1.5);
    ribbon.userData = { rotSpeed: 0.04 + i * 0.015 };
    group.add(ribbon);
    ribbons.push(ribbon);
  }

  let mouseX = 0;
  let mouseY = 0;
  let targetX = 0;
  let targetY = 0;
  let rafId = null;
  let paused = document.hidden;

  const onMouseMove = (e) => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 1.6;
    targetY = (e.clientY / window.innerHeight - 0.5) * -1.2;
  };

  const onResize = () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };

  const onVisibilityChange = () => {
    paused = document.hidden;
    if (!paused && rafId === null) {
      rafId = requestAnimationFrame(animate);
    }
  };

  window.addEventListener('mousemove', onMouseMove, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  document.addEventListener('visibilitychange', onVisibilityChange);

  const clock = new THREE.Clock();

  function animate() {
    if (paused) {
      rafId = null;
      return;
    }

    const t = clock.getElapsedTime();
    mouseX += (targetX - mouseX) * 0.04;
    mouseY += (targetY - mouseY) * 0.04;

    group.rotation.y = mouseX * 0.18;
    group.rotation.x = mouseY * 0.14;

    for (const s of spheres) {
      const { baseX, baseY, speed, phase } = s.userData;
      s.position.y = baseY + Math.sin(t * speed + phase) * 0.85;
      s.position.x = baseX + Math.cos(t * speed * 0.7 + phase) * 0.55;
    }

    for (const r of ribbons) {
      r.rotation.z += r.userData.rotSpeed * 0.012;
      r.rotation.x += r.userData.rotSpeed * 0.006;
    }

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }

  rafId = requestAnimationFrame(animate);
}

