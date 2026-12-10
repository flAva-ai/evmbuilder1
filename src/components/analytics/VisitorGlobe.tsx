"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";

type Location = {
  country: string; countryCode: string; region: string; city: string;
  lat: number; lon: number; visitors: number; pageViews: number;
};
type AnalyticsResponse = {
  locations: Location[];
  totals: { events: number; visitors: number; transactions: number };
  updatedAt: string;
};

const EARTH_TEXTURE = "https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/planets/earth_atmos_2048.jpg";

function latLonToVector(lat: number, lon: number, radius: number) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -Math.sin(phi) * Math.cos(theta) * radius,
    Math.cos(phi) * radius,
    Math.sin(phi) * Math.sin(theta) * radius,
  );
}

export default function VisitorGlobe() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<AnalyticsResponse>({
    locations: [], totals: { events: 0, visitors: 0, transactions: 0 }, updatedAt: "",
  });
  const [selected, setSelected] = useState<Location | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/analytics/locations?websiteId=flava", { cache: "no-store" });
        if (!response.ok) throw new Error("Analytics API unavailable");
        const result = (await response.json()) as AnalyticsResponse;
        if (active) { setData(result); setError(""); }
      } catch { if (active) setError("Could not load location data. Check MongoDB configuration."); }
    };
    void load();
    const interval = window.setInterval(load, Number(process.env.NEXT_PUBLIC_ANALYTICS_POLL_MS) || 15000);
    return () => { active = false; window.clearInterval(interval); };
  }, []);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#090b12");
    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.1, 100);
    camera.position.set(0, 0, 3.25);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);

    const labels = new CSS2DRenderer();
    labels.setSize(mount.clientWidth, mount.clientHeight);
    Object.assign(labels.domElement.style, { position: "absolute", inset: "0", pointerEvents: "none" });
    mount.appendChild(labels.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.45;
    controls.minDistance = 1.6;
    controls.maxDistance = 6;

    scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.1);
    sun.position.set(4, 2, 4);
    scene.add(sun);

    const globe = new THREE.Group();
    scene.add(globe);
    const texture = new THREE.TextureLoader().load(EARTH_TEXTURE);
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(1, 64, 64),
      new THREE.MeshPhongMaterial({ map: texture, shininess: 12 }),
    );
    globe.add(earth);

    const atmosphere = new THREE.Mesh(
      new THREE.SphereGeometry(1.025, 64, 64),
      new THREE.MeshBasicMaterial({ color: 0x6655ff, transparent: true, opacity: 0.08, side: THREE.BackSide }),
    );
    globe.add(atmosphere);

    const pinGroup = new THREE.Group();
    globe.add(pinGroup);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const clickable: THREE.Object3D[] = [];

    const addPins = (locations: Location[]) => {
      pinGroup.clear();
      clickable.length = 0;
      locations.forEach((location) => {
        const normal = latLonToVector(location.lat, location.lon, 1.008).normalize();
        const pin = new THREE.Group();
        pin.position.copy(normal.clone().multiplyScalar(1.002));
        pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
        pin.userData.location = location;

        const radius = Math.min(0.035, 0.012 + Math.log1p(location.visitors) * 0.004);
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 12, 12),
          new THREE.MeshBasicMaterial({ color: 0xa78bfa }),
        );
        dot.position.y = 0.018;
        pin.add(dot);
        const glow = new THREE.Mesh(
          new THREE.SphereGeometry(radius * 2.2, 12, 12),
          new THREE.MeshBasicMaterial({ color: 0x8b5cf6, transparent: true, opacity: 0.2 }),
        );
        glow.position.y = 0.018;
        pin.add(glow);
        pin.userData.dot = dot;
        clickable.push(dot);

        const labelElement = document.createElement("div");
        labelElement.textContent = `${location.city} · ${location.visitors}`;
        Object.assign(labelElement.style, {
          color: "#ddd6fe", fontSize: "11px", fontWeight: "600",
          textShadow: "0 1px 5px #000", whiteSpace: "nowrap",
          background: "rgba(10,10,20,.65)", padding: "3px 6px", borderRadius: "5px",
        });
        const label = new CSS2DObject(labelElement);
        label.position.y = 0.07;
        pin.add(label);
        pinGroup.add(pin);
      });
    };
    addPins(data.locations);

    const onPointerDown = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(clickable, false)[0];
      if (hit) {
        const pin = hit.object.parent;
        const location = pin?.userData.location as Location | undefined;
        if (location) setSelected(location);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);

    const resize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      camera.aspect = width / Math.max(height, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      labels.setSize(width, height);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    let frame = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      frame = requestAnimationFrame(animate);
      controls.update();
      const elapsed = clock.getElapsedTime();
      pinGroup.children.forEach((pin) => {
        const dot = pin.userData.dot as THREE.Mesh | undefined;
        if (dot) dot.scale.setScalar(1 + Math.sin(elapsed * 2.4) * 0.12);
      });
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      controls.dispose();
      texture.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      mount.removeChild(labels.domElement);
    };
  // Rebuild pins when API data changes; component is intentionally re-created for this starter.
  }, [data.locations]);

  return (
    <section style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 280px", gap: 16 }}>
      <div ref={mountRef} style={{ height: 560, minHeight: 360, position: "relative", overflow: "hidden", border: "1px solid #25283a", borderRadius: 16 }} />
      <aside style={{ border: "1px solid #25283a", borderRadius: 16, padding: 18, background: "#10121c" }}>
        <h2 style={{ marginTop: 0 }}>Last 24 hours</h2>
        <Metric label="Unique visitors" value={data.totals.visitors} />
        <Metric label="Events" value={data.totals.events} />
        <Metric label="Transactions recorded" value={data.totals.transactions} />
        <hr style={{ borderColor: "#292d40", margin: "20px 0" }} />
        <h3>Top locations</h3>
        {data.locations.slice(0, 8).map((location) => (
          <button key={`${location.countryCode}-${location.city}`} onClick={() => setSelected(location)}
            style={{ display: "flex", width: "100%", justifyContent: "space-between", gap: 8, color: "#e5e7eb", background: "transparent", border: 0, borderBottom: "1px solid #25283a", padding: "10px 0", cursor: "pointer", textAlign: "left" }}>
            <span>{location.city}, {location.countryCode}</span><strong>{location.visitors}</strong>
          </button>
        ))}
        {selected && (
          <div style={{ marginTop: 18, padding: 12, borderRadius: 10, background: "#1b1930" }}>
            <strong>{selected.city}, {selected.country}</strong>
            <p style={{ marginBottom: 4, color: "#c4b5fd", fontSize: 13 }}>{selected.visitors} visitors · {selected.pageViews} page views</p>
            <button onClick={() => setSelected(null)} style={{ color: "#c4b5fd", background: "none", border: 0, padding: 0, cursor: "pointer" }}>Clear selection</button>
          </div>
        )}
        {error && <p style={{ color: "#fca5a5", fontSize: 12 }}>{error}</p>}
      </aside>
      <style>{`@media (max-width: 850px) { section { grid-template-columns: 1fr !important; } }`}</style>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div style={{ margin: "16px 0" }}><div style={{ color: "#9ca3af", fontSize: 13 }}>{label}</div><strong style={{ fontSize: 28 }}>{value.toLocaleString()}</strong></div>;
}
