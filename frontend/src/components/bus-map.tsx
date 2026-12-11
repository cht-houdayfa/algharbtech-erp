"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";

export type MapBus = { id: number; lat: number; lon: number; label: string; stale?: boolean; tone?: "brand" | "sand" };
export type MapStop = { id: number; lat: number; lon: number; label: string; highlight?: boolean };

const CASABLANCA: [number, number] = [33.5731, -7.5898];

function escape(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * A map of buses (with their trail) and stops, on OpenStreetMap tiles. Markers move in place when the props change;
 * the view fits the markers once, then the user's zoom and pan are kept.
 */
export function BusMap({ buses, stops = [], trails = [], height = 360, label }: {
  buses: MapBus[]; stops?: MapStop[]; trails?: [number, number][][]; height?: number; label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const fitted = useRef(false);
  const data = useRef({ buses, stops, trails });

  const draw = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !box.current || map.current) return;
      const m = L.map(box.current, { zoomControl: true, attributionControl: true }).setView(CASABLANCA, 12);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      map.current = m;
      layer.current = L.layerGroup().addTo(m);
      draw.current = () => {
        const group = layer.current!;
        group.clearLayers();
        const { buses: bs, stops: ss, trails: ts } = data.current;
        for (const t of ts) if (t.length > 1) L.polyline(t, { color: "#0f766e", weight: 4, opacity: 0.5 }).addTo(group);
        for (const s of ss) {
          L.circleMarker([s.lat, s.lon], {
            radius: s.highlight ? 9 : 6, color: s.highlight ? "#b45309" : "#57534e", weight: 2,
            fillColor: s.highlight ? "#fbbf24" : "#ffffff", fillOpacity: 1,
          }).bindTooltip(escape(s.label)).addTo(group);
        }
        for (const b of bs) {
          const color = b.stale ? "#a8a29e" : b.tone === "sand" ? "#92400e" : "#0f766e";
          const icon = L.divIcon({
            className: "",
            html: `<div style="display:flex;align-items:center;gap:4px;transform:translate(-14px,-14px)"><span style="display:grid;place-items:center;width:28px;height:28px;border-radius:9999px;background:${color};color:#fff;font-size:15px;box-shadow:0 1px 4px rgba(0,0,0,.35)">🚌</span><span dir="auto" style="background:#fff;border-radius:6px;padding:1px 6px;font:600 12px system-ui;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.25)">${escape(b.label)}</span></div>`,
          });
          L.marker([b.lat, b.lon], { icon, keyboard: false }).addTo(group);
        }
        if (!fitted.current) {
          const points: [number, number][] = [...bs.map((b) => [b.lat, b.lon] as [number, number]), ...ss.map((s) => [s.lat, s.lon] as [number, number])];
          if (points.length === 1) m.setView(points[0], 15);
          else if (points.length > 1) m.fitBounds(L.latLngBounds(points), { padding: [30, 30], maxZoom: 16 });
          if (points.length) fitted.current = true;
        }
      };
      draw.current();
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
      draw.current = null;
      fitted.current = false;
    };
  }, []);

  useEffect(() => {
    data.current = { buses, stops, trails };
    draw.current?.();
  }, [buses, stops, trails]);

  return <div ref={box} role="img" aria-label={label} style={{ height }} className="z-0 w-full overflow-hidden rounded-xl ring-1 ring-sand-200" />;
}
