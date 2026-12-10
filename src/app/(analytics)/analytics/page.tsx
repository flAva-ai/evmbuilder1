import VisitorGlobe from "@/components/analytics/VisitorGlobe";

export default function HomePage() {
  return (
    <main style={{ minHeight: "100vh", padding: "32px", maxWidth: 1400, margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <div>
          <div style={{ color: "#a78bfa", fontSize: 12, letterSpacing: 3 }}>FLAVA / PLATFORM INSIGHTS</div>
          <h1 style={{ margin: "8px 0", fontSize: 32 }}>Global activity</h1>
          <p style={{ color: "#9ca3af", marginTop: 0 }}>Website visitors, builder usage and on-chain events.</p>
        </div>
        <span style={{ border: "1px solid #334155", borderRadius: 20, padding: "8px 12px", color: "#86efac" }}>● Analytics API</span>
      </header>
      <VisitorGlobe />
      <p style={{ color: "#6b7280", fontSize: 12, marginTop: 24 }}>
        Location is approximate and based on IP geolocation. Sample locations are not inserted automatically.
      </p>
    </main>
  );
}
