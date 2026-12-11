// The calm room around the panel: a deep blue-violet gradient sky, a softly
// lit floor disc with faint rings, and slow drifting motes. Nothing flashes,
// nothing moves fast; everything is unlit (no lights to compute).
import * as THREE from "three";

export interface World {
  group: THREE.Group;
  update(timeSec: number): void;
  dispose(): void;
}

function floorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(60, 80, 120, 0.85)");
  g.addColorStop(0.35, "rgba(30, 40, 70, 0.7)");
  g.addColorStop(1, "rgba(10, 12, 24, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "rgba(140, 170, 220, 0.18)";
  ctx.lineWidth = 2;
  for (let rr = 64; rr < size / 2; rr += 64) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, rr, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createWorld(floorY: number): World {
  const group = new THREE.Group();

  const skyGeo = new THREE.SphereGeometry(60, 48, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      top: { value: new THREE.Color("#1a1440") },
      horizon: { value: new THREE.Color("#2b3a66") },
      bottom: { value: new THREE.Color("#05060c") },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 c = h > 0.0 ? mix(horizon, top, pow(h, 0.6)) : mix(horizon, bottom, pow(-h, 0.4));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  group.add(sky);

  const floorTex = floorTexture();
  const floorMat = new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  group.add(floor);

  const count = 260;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = 6 + Math.random() * 18;
    positions[i * 3] = Math.cos(a) * rad;
    positions[i * 3 + 1] = floorY + 0.3 + Math.random() * 9;
    positions[i * 3 + 2] = Math.sin(a) * rad;
  }
  const motesGeo = new THREE.BufferGeometry();
  motesGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const motesMat = new THREE.PointsMaterial({ color: "#a8c4ff", size: 0.06, transparent: true, opacity: 0.55, depthWrite: false });
  const motes = new THREE.Points(motesGeo, motesMat);
  group.add(motes);

  return {
    group,
    update(t) {
      motes.rotation.y = t * 0.004;
      motesMat.opacity = 0.45 + 0.1 * Math.sin(t * 0.25);
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      floor.geometry.dispose();
      floorMat.dispose();
      floorTex.dispose();
      motesGeo.dispose();
      motesMat.dispose();
    },
  };
}
