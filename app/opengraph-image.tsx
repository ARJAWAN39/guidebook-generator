import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#070b16", color: "white" }}><div style={{ color: "#a5b4fc", fontSize: 28 }}>GUIDEBOOK AUTOMATION</div><div style={{ fontSize: 72, fontWeight: 800, marginTop: 24 }}>Professional WordPress guidebooks from real evidence.</div></div>, size);
}
