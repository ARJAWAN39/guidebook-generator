import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 76, background: "#f3f1ec", color: "#171717" }}><div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 26, fontWeight: 700 }}><span style={{ width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 9, background: "#171717", color: "white" }}>G</span>Guidebook</div><div style={{ display: "flex", flexDirection: "column", fontSize: 82, fontWeight: 750, letterSpacing: -4, lineHeight: 1.02 }}><span>Site live.</span><span style={{ color: "#c90019" }}>Handover done.</span></div><div style={{ fontSize: 24, color: "#66615a" }}>WordPress workflows, captured as clear client manuals.</div></div>, size);
}
