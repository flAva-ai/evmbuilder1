"use client";

import { useCallback, useEffect, useState } from "react";
import { api, btn, card, field, primary, Status, td, th } from "./ui";

const PLACES = [
  ["after-action", "After an action (tools)"],
  ["dashboard", "Dashboard (bottom)"],
  ["guide", "Guide page"],
  ["pricing", "Pricing page"],
  ["interstitial", "Pop-up after actions (your own ads only)"],
] as const;
type Place = (typeof PLACES)[number][0];
type Order = "house-first" | "google-first" | "house-only" | "google-only";

interface AdSettings {
  enabled: boolean;
  google: { enabled: boolean; publisherId: string; consentConfirmed: boolean; slots: Partial<Record<Place, string>> };
  placements: Record<Place, { enabled: boolean; order: Order }>;
  interstitial: { minMinutesBetween: number; maxPerSession: number };
}
interface Ad {
  _id: string;
  name: string;
  title: string;
  body: string;
  cta: string;
  linkUrl: string;
  imageUrl: string | null;
  placements: Place[];
  weight: number;
  enabled: boolean;
  startsAt: number | null;
  endsAt: number | null;
  impressions: number;
  clicks: number;
}
type Msg = { ok: boolean; text: string } | null;
const blank = { name: "", title: "", body: "", cta: "Learn more", linkUrl: "", imageUrl: "", placements: ["after-action", "dashboard"] as Place[], weight: "1", startsAt: "", endsAt: "" };
const dateInput = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : "");

/** Ads for people without Pro: your own cards, Google AdSense, where they appear and how often. */
export function AdsTab() {
  const [cfg, setCfg] = useState<AdSettings | null>(null);
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, Msg>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, a] = await Promise.all([api<{ ads: AdSettings }>("/api/admin/settings"), api<{ ads: Ad[] }>("/api/admin/ads")]);
      setCfg(s.ads);
      setSlots(Object.fromEntries(PLACES.map(([p]) => [p, s.ads.google.slots[p] ?? ""])));
      setNow(Date.now());
      setAds(a.ads);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load.");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const say = (k: string, m: Msg) => setMsg((x) => ({ ...x, [k]: m }));
  async function saveCfg(section: string) {
    if (!cfg) return;
    setBusy(section);
    say(section, null);
    try {
      const body = { ads: { enabled: cfg.enabled, google: { ...cfg.google, slots: Object.fromEntries(Object.entries(slots).filter(([, v]) => v.trim())) }, placements: cfg.placements, interstitial: cfg.interstitial } };
      await api("/api/admin/settings", { method: "PUT", body });
      await load();
      say(section, { ok: true, text: "Saved. Live within about 10 seconds." });
    } catch (e) {
      say(section, { ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setBusy(null);
    }
  }
  async function saveAd() {
    setBusy("ad");
    say("ad", null);
    try {
      const body = { ...form, weight: Number(form.weight), startsAt: form.startsAt ? `${form.startsAt}T00:00:00Z` : null, endsAt: form.endsAt ? `${form.endsAt}T23:59:59Z` : null };
      if (editing) await api("/api/admin/ads", { method: "PATCH", body: { id: editing, ...body } });
      else await api("/api/admin/ads", { method: "POST", body });
      setForm(blank);
      setEditing(null);
      await load();
      say("ad", { ok: true, text: editing ? "Ad updated." : "Ad created." });
    } catch (e) {
      say("ad", { ok: false, text: e instanceof Error ? e.message : "Couldn't save the ad." });
    } finally {
      setBusy(null);
    }
  }
  async function adAct(run: () => Promise<unknown>) {
    try {
      await run();
      setAsking(null);
      await load();
    } catch (e) {
      say("ad", { ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    }
  }

  if (error) return <p role="alert" className="mt-4 text-[13px] text-[var(--danger-text)]">{error}</p>;
  if (!cfg || !ads) return <p className="mt-4 text-[12px] text-[var(--text-tertiary)]">Loading…</p>;
  const h2 = "text-[13px] font-semibold mb-1";
  const hint = "text-[11.5px] text-[var(--text-tertiary)] mb-2 leading-snug";
  const lbl = "text-[12px] text-[var(--text-secondary)]";
  const togglePlace = (p: Place) => setForm((f) => ({ ...f, placements: f.placements.includes(p) ? f.placements.filter((x) => x !== p) : [...f.placements, p] }));

  return (
    <div className="mt-5 space-y-8" data-testid="ads-tab">
      <section aria-label="Ad settings">
        <h2 className={h2}>Ads for people without Pro</h2>
        <p className={hint}>People with Pro never see ads. Every ad is labelled &quot;Sponsored&quot; or &quot;Advertisement&quot; with a &quot;Remove ads with Pro&quot; link. Ads never appear on the Deploy tab, wallet or signing screens, sign-in, the tour or this admin area.</p>
        <div className={`${card} p-4 space-y-3`}>
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)]">
            <input type="checkbox" data-testid="ads-enabled" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
            Show ads (master switch)
          </label>
          <div className="overflow-x-auto">
          <table className="w-full" data-testid="ads-places">
            <thead>
              <tr className="border-b border-[var(--border-hairline)]">
                <th className={th}>On</th>
                <th className={th}>Place</th>
                <th className={th}>What to show</th>
                <th className={th}>Google ad unit ID</th>
              </tr>
            </thead>
            <tbody>
              {PLACES.map(([p, label]) => (
                <tr key={p} className="border-b border-[var(--border-hairline)] last:border-0">
                  <td className={td}>
                    <input type="checkbox" aria-label={`${label} on`} data-testid={`place-on-${p}`} checked={cfg.placements[p].enabled} onChange={(e) => setCfg({ ...cfg, placements: { ...cfg.placements, [p]: { ...cfg.placements[p], enabled: e.target.checked } } })} />
                  </td>
                  <td className={`${td} text-[var(--text-primary)]`}>{label}</td>
                  <td className={td}>
                    <select aria-label={`${label} order`} data-testid={`place-order-${p}`} value={cfg.placements[p].order} onChange={(e) => setCfg({ ...cfg, placements: { ...cfg.placements, [p]: { ...cfg.placements[p], order: e.target.value as Order } } })} className={field}>
                      <option value="house-first">Your ads, then Google</option>
                      <option value="google-first">Google, then your ads</option>
                      <option value="house-only">Your ads only</option>
                      <option value="google-only" disabled={p === "interstitial"}>Google only</option>
                    </select>
                  </td>
                  <td className={td}>
                    {p === "interstitial" ? (
                      <span className="text-[var(--text-tertiary)]">not allowed</span>
                    ) : (
                      <input aria-label={`${label} ad unit`} data-testid={`slot-${p}`} inputMode="numeric" placeholder="1234567890" value={slots[p] ?? ""} onChange={(e) => setSlots({ ...slots, [p]: e.target.value })} className={`${field} w-36 font-mono`} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={lbl}>
              Pop-up: minutes between pop-ups
              <input data-testid="inter-minutes" inputMode="numeric" value={cfg.interstitial.minMinutesBetween} onChange={(e) => setCfg({ ...cfg, interstitial: { ...cfg.interstitial, minMinutesBetween: Number(e.target.value) || 0 } })} className={`${field} block w-full mt-1`} />
            </label>
            <label className={lbl}>
              Pop-up: most per visit
              <input data-testid="inter-max" inputMode="numeric" value={cfg.interstitial.maxPerSession} onChange={(e) => setCfg({ ...cfg, interstitial: { ...cfg.interstitial, maxPerSession: Number(e.target.value) || 0 } })} className={`${field} block w-full mt-1`} />
            </label>
          </div>
          <p className={hint}>A pop-up only appears after a person&apos;s second finished action, can be closed straight away, and never shows on top of another window.</p>
        </div>
      </section>

      <section aria-label="Google AdSense">
        <h2 className={h2}>Google AdSense</h2>
        <p className={hint}>
          Set up AdSense first (adsense.google.com): add and verify your site, wait for approval, then create one display ad unit per place above and paste the IDs. Under Privacy &amp; messaging, create and publish a European regulations message; Google requires a consent message for visitors in the UK and EU. Your <span className="font-mono">/ads.txt</span> file is served for you once the publisher ID is saved.
        </p>
        <div className={`${card} p-4 space-y-3`}>
          <label className={`${lbl} block`}>
            Publisher ID
            <input data-testid="google-publisher" placeholder="ca-pub-1234567890123456" value={cfg.google.publisherId} onChange={(e) => setCfg({ ...cfg, google: { ...cfg.google, publisherId: e.target.value } })} className={`${field} block w-full max-w-sm mt-1 font-mono`} />
          </label>
          <label className="flex items-start gap-2 text-[12.5px] text-[var(--text-primary)]">
            <input type="checkbox" className="mt-0.5" data-testid="google-consent" checked={cfg.google.consentConfirmed} onChange={(e) => setCfg({ ...cfg, google: { ...cfg.google, consentConfirmed: e.target.checked } })} />
            <span>I have published Google&apos;s consent message (Privacy &amp; messaging) for the UK and EU. Google ads won&apos;t load until this is ticked.</span>
          </label>
          <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-primary)]">
            <input type="checkbox" data-testid="google-enabled" checked={cfg.google.enabled} onChange={(e) => setCfg({ ...cfg, google: { ...cfg.google, enabled: e.target.checked } })} />
            Turn Google ads on
          </label>
        </div>
      </section>
      <div className="flex items-center gap-3 -mt-4">
        <button className={primary} disabled={busy === "cfg"} data-testid="save-ads" onClick={() => void saveCfg("cfg")}>
          Save ad settings
        </button>
        <Status msg={msg.cfg ?? null} />
      </div>

      <section aria-label="Your ads">
        <h2 className={h2}>Your own ads</h2>
        <p className={hint}>Sponsor or promo cards. The link and image must be public https addresses. Clicks go through Flava so they can be counted; views count when at least half the card is on screen.</p>
        <form
          className={`${card} p-4 grid gap-3 sm:grid-cols-2`}
          onSubmit={(e) => {
            e.preventDefault();
            void saveAd();
          }}
        >
          <label className={lbl}>Name (only you see it)<input data-testid="ad-name" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={lbl}>Headline<input data-testid="ad-title" maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={`${lbl} sm:col-span-2`}>Text (optional)<input data-testid="ad-body" maxLength={200} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={lbl}>Button label<input data-testid="ad-cta-input" maxLength={24} value={form.cta} onChange={(e) => setForm({ ...form, cta: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={lbl}>Link (https)<input data-testid="ad-link" value={form.linkUrl} onChange={(e) => setForm({ ...form, linkUrl: e.target.value })} className={`${field} block w-full mt-1 font-mono`} /></label>
          <label className={lbl}>Image (https, optional)<input data-testid="ad-image" value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} className={`${field} block w-full mt-1 font-mono`} /></label>
          <label className={lbl}>Weight (1 to 100; higher shows more)<input data-testid="ad-weight" inputMode="numeric" value={form.weight} onChange={(e) => setForm({ ...form, weight: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={lbl}>Starts (optional)<input type="date" data-testid="ad-starts" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <label className={lbl}>Ends (optional)<input type="date" data-testid="ad-ends" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className={`${field} block w-full mt-1`} /></label>
          <fieldset className="sm:col-span-2">
            <legend className={lbl}>Show in</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
              {PLACES.map(([p, label]) => (
                <label key={p} className="flex items-center gap-1.5 text-[12px] text-[var(--text-primary)]">
                  <input type="checkbox" data-testid={`ad-place-${p}`} checked={form.placements.includes(p)} onChange={() => togglePlace(p)} /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="sm:col-span-2 flex items-center gap-3">
            <button type="submit" disabled={busy === "ad"} data-testid="ad-save" className={primary}>{editing ? "Update ad" : "Create ad"}</button>
            {editing && <button type="button" className={btn} onClick={() => { setEditing(null); setForm(blank); }}>Cancel edit</button>}
            <Status msg={msg.ad ?? null} />
          </div>
        </form>

        <div className={`${card} mt-3 overflow-x-auto`}>
          <table className="w-full" data-testid="ads-table">
            <thead>
              <tr className="border-b border-[var(--border-hairline)]">
                <th className={th}>Ad</th>
                <th className={th}>Places</th>
                <th className={th}>Views</th>
                <th className={th}>Clicks</th>
                <th className={th}>Click rate</th>
                <th className={th}>Status</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody>
              {ads.map((a) => (
                <tr key={a._id} className="border-b border-[var(--border-hairline)] last:border-0" data-testid={`ad-row-${a.name}`}>
                  <td className={`${td} text-[var(--text-primary)]`}>{a.name}<div className="text-[11px] text-[var(--text-tertiary)]">{a.title}</div></td>
                  <td className={td}>{a.placements.join(", ")}</td>
                  <td className={td} data-testid={`ad-views-${a.name}`}>{a.impressions}</td>
                  <td className={td} data-testid={`ad-clicks-${a.name}`}>{a.clicks}</td>
                  <td className={td}>{a.impressions ? `${((a.clicks / a.impressions) * 100).toFixed(1)}%` : "-"}</td>
                  <td className={td}>{a.enabled ? (a.endsAt && a.endsAt < now ? "ended" : a.startsAt && a.startsAt > now ? "scheduled" : "on") : "off"}</td>
                  <td className={`${td} space-x-3`}>
                    <button className="underline" data-testid={`ad-toggle-${a.name}`} onClick={() => void adAct(() => api("/api/admin/ads", { method: "PATCH", body: { id: a._id, enabled: !a.enabled } }))}>{a.enabled ? "Turn off" : "Turn on"}</button>
                    <button className="underline" data-testid={`ad-edit-${a.name}`} onClick={() => { setEditing(a._id); setForm({ name: a.name, title: a.title, body: a.body, cta: a.cta, linkUrl: a.linkUrl, imageUrl: a.imageUrl ?? "", placements: a.placements, weight: String(a.weight), startsAt: dateInput(a.startsAt), endsAt: dateInput(a.endsAt) }); }}>Edit</button>
                    {asking === a._id ? (
                      <span>
                        Delete? <button className="underline text-[var(--danger-text)]" data-testid={`ad-del-yes-${a.name}`} onClick={() => void adAct(() => api("/api/admin/ads", { method: "DELETE", body: { id: a._id } }))}>Yes</button>{" "}
                        <button className="underline" onClick={() => setAsking(null)}>No</button>
                      </span>
                    ) : (
                      <button className="underline hover:text-[var(--danger-text)]" data-testid={`ad-del-${a.name}`} onClick={() => setAsking(a._id)}>Delete</button>
                    )}
                  </td>
                </tr>
              ))}
              {ads.length === 0 && <tr><td className={td} colSpan={7}>No ads yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
