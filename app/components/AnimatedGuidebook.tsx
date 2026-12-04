"use client";

import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import * as THREE from "three";
import gsap from "gsap";

export interface AnimatedGuidebookHandle {
  goToSpread: (index: number) => void;
  next: () => void;
  prev: () => void;
}

interface AnimatedGuidebookProps {
  theme: "light" | "dark";
  onStateChange?: (state: { spread: number; isOpen: boolean }) => void;
}

export const TOTAL_SPREADS = 5; // 0: Closed Cover, 1: Colophon + TOC, 2: Live Toolbar, 3: Elementor Editor, 4: Layout Structure

const PAGE_W = 2.06;
const PAGE_H = 2.86;
const COVER_W = 2.13;
const COVER_H = 2.95;
const COVER_T = 0.042;
const SEG_X = 44;
const SEG_Y = 12;
const LEAF_COUNT = 3;
const TEX_W = 1280;
const TEX_H = 1776;
const CANVAS_SCALE = TEX_W / 1024;

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Gentle S-curve blended with linear so page turns stay calm & constant mid-flight instead of snapping */
function calmRamp(x: number) {
  const t = Math.max(0, Math.min(1, x));
  const s = t * t * (3 - 2 * t);
  return t * 0.55 + s * 0.45;
}

function createHiResCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.scale(CANVAS_SCALE, CANVAS_SCALE);
  return { canvas, ctx };
}

function drawPaperBase(ctx: CanvasRenderingContext2D, w: number, h: number, side: "left" | "right") {
  ctx.fillStyle = "#faf7f0";
  ctx.fillRect(0, 0, w, h);

  // Subtle realistic spine gutter shadow
  const gutter =
    side === "right"
      ? ctx.createLinearGradient(0, 0, w * 0.16, 0)
      : ctx.createLinearGradient(w, 0, w * 0.84, 0);
  gutter.addColorStop(0, "rgba(25, 20, 14, 0.14)");
  gutter.addColorStop(0.45, "rgba(25, 20, 14, 0.04)");
  gutter.addColorStop(1, "rgba(25, 20, 14, 0)");
  ctx.fillStyle = gutter;
  ctx.fillRect(0, 0, w, h);

  // Subtle hairline page frame
  ctx.strokeStyle = "rgba(20, 18, 16, 0.06)";
  ctx.lineWidth = 2;
  ctx.strokeRect(42, 46, w - 84, h - 92);
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
): number {
  const words = text.split(" ");
  let line = "";
  let curY = y;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, curY);
      line = word;
      curY += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) {
    ctx.fillText(line, x, curY);
    curY += lineHeight;
  }
  return curY;
}

function createFrontCoverCanvas(coverImg?: HTMLImageElement): HTMLCanvasElement {
  const { canvas, ctx } = createHiResCanvas();
  const w = 1024;
  const h = 1420;
  ctx.fillStyle = "#faf8f4";
  ctx.fillRect(0, 0, w, h);

  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    ctx.drawImage(coverImg, 0, 0, w, h);
  } else {
    ctx.strokeStyle = "#c90019";
    ctx.lineWidth = 5;
    ctx.strokeRect(56, 56, w - 112, h - 112);
    ctx.fillStyle = "#c90019";
    ctx.font = '600 112px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.fillText("shinjiru", w / 2, h / 2 + 30);
    ctx.textAlign = "left";
  }

  // Subtle vertical bookbinding hinge crease near left spine
  const crease = ctx.createLinearGradient(0, 0, 58, 0);
  crease.addColorStop(0, "rgba(0, 0, 0, 0.12)");
  crease.addColorStop(0.28, "rgba(255, 255, 255, 0.28)");
  crease.addColorStop(0.55, "rgba(0, 0, 0, 0.04)");
  crease.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = crease;
  ctx.fillRect(0, 0, 58, h);
  return canvas;
}

function createColophonCanvas(logoImg?: HTMLImageElement): HTMLCanvasElement {
  const { canvas, ctx } = createHiResCanvas();
  const w = 1024;
  const h = 1420;
  drawPaperBase(ctx, w, h, "left");

  ctx.fillStyle = "#c90019";
  ctx.fillRect(96, 128, 82, 7);

  ctx.font = '600 28px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("WEBSITE GUIDEBOOK", 96, 190);

  ctx.fillStyle = "#141416";
  ctx.font = '600 82px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("WordPress", 96, 294);
  ctx.fillText("Website Manual", 96, 382);

  ctx.fillStyle = "#4d4841";
  ctx.font = '400 35px "Jost Variable", Jost, system-ui, sans-serif';
  drawWrapped(
    ctx,
    "A practical guide to managing your live WordPress site.",
    96,
    458,
    780,
    52,
  );

  // Footer colophon metadata matching ScanGuidebookTab.tsx
  ctx.fillStyle = "rgba(20, 18, 16, 0.12)";
  ctx.fillRect(96, 1022, 832, 2);

  const rows = [
    ["Prepared by", "Shinjiru Technology"],
    ["Format", "A4 Print & Markdown"],
  ];
  let ry = 1090;
  rows.forEach(([k, v]) => {
    ctx.fillStyle = "#777067";
    ctx.font = '500 30px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.fillText(k, 96, ry);
    ctx.fillStyle = "#141416";
    ctx.font = '600 30px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.textAlign = "right";
    ctx.fillText(v, 928, ry);
    ctx.textAlign = "left";
    ry += 58;
  });

  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    const lh = 60;
    const lw = (logoImg.naturalWidth / logoImg.naturalHeight) * lh;
    ctx.drawImage(logoImg, 96, 1246, lw, lh);
  } else {
    ctx.fillStyle = "#c90019";
    ctx.font = '600 46px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.fillText("shinjiru", 96, 1294);
  }

  return canvas;
}

function createTocCanvas(): HTMLCanvasElement {
  const { canvas, ctx } = createHiResCanvas();
  const w = 1024;
  const h = 1420;
  drawPaperBase(ctx, w, h, "right");

  ctx.fillStyle = "#c90019";
  ctx.font = '600 28px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("SHINJIRU HANDOVER", 96, 168);

  ctx.fillStyle = "#141416";
  ctx.font = '600 72px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("WordPress Guidebook", 96, 258);

  ctx.fillStyle = "#c90019";
  ctx.fillRect(96, 298, 78, 6);

  const items = [
    ["01", "Live Page Editor", "04"],
    ["02", "Sections & Widgets", "08"],
    ["03", "Layout Structure", "14"],
    ["04", "Media Library", "20"],
    ["05", "Menus & Settings", "26"],
  ];

  let y = 422;
  items.forEach(([num, title, pg]) => {
    ctx.fillStyle = "#c90019";
    ctx.font = '700 33px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.fillText(num, 96, y);

    ctx.fillStyle = "#141416";
    ctx.font = '500 35px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.fillText(title, 178, y);

    ctx.fillStyle = "#777067";
    ctx.font = '500 30px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.textAlign = "right";
    ctx.fillText(pg, 924, y);
    ctx.textAlign = "left";

    ctx.fillStyle = "rgba(20, 18, 16, 0.1)";
    ctx.fillRect(96, y + 34, 828, 2);
    y += 118;
  });

  ctx.fillStyle = "#777067";
  ctx.font = '500 26px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("Printable A4 Manual", 96, 1296);
  return canvas;
}

function createChapterTextCanvas(
  chapter: string,
  pageNo: string,
  title: string,
  lead: string,
  steps: string[],
): HTMLCanvasElement {
  const { canvas, ctx } = createHiResCanvas();
  const w = 1024;
  const h = 1420;
  drawPaperBase(ctx, w, h, "left");

  ctx.fillStyle = "#c90019";
  ctx.font = '600 28px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText(chapter, 96, 162);

  ctx.fillStyle = "#777067";
  ctx.textAlign = "right";
  ctx.fillText(pageNo, 924, 162);
  ctx.textAlign = "left";

  ctx.fillStyle = "#141416";
  ctx.font = '600 66px "Jost Variable", Jost, system-ui, sans-serif';
  let curY = drawWrapped(ctx, title, 96, 254, 820, 78);

  ctx.fillStyle = "#4d4841";
  ctx.font = '400 34px "Jost Variable", Jost, system-ui, sans-serif';
  curY = drawWrapped(ctx, lead, 96, curY + 22, 820, 50);

  ctx.fillStyle = "rgba(20, 18, 16, 0.11)";
  ctx.fillRect(96, curY + 34, 828, 2);

  let stepY = curY + 124;
  steps.forEach((step, idx) => {
    ctx.fillStyle = "#c90019";
    ctx.beginPath();
    ctx.arc(124, stepY - 12, 26, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = '700 28px "Jost Variable", Jost, system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(String(idx + 1), 124, stepY - 2);
    ctx.textAlign = "left";

    ctx.fillStyle = "#141416";
    ctx.font = '500 34px "Jost Variable", Jost, system-ui, sans-serif';
    stepY = drawWrapped(ctx, step, 178, stepY, 730, 48) + 48;
  });

  ctx.fillStyle = "#777067";
  ctx.font = '500 26px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("Verified against live WordPress workspace", 96, 1296);
  return canvas;
}

function createFigureCanvas(
  figureTag: string,
  pageNo: string,
  title: string,
  caption: string,
  img?: HTMLImageElement,
): HTMLCanvasElement {
  const { canvas, ctx } = createHiResCanvas();
  const w = 1024;
  const h = 1420;
  drawPaperBase(ctx, w, h, "right");

  ctx.fillStyle = "#c90019";
  ctx.font = '600 28px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText(figureTag, 96, 162);

  ctx.fillStyle = "#777067";
  ctx.textAlign = "right";
  ctx.fillText(pageNo, 924, 162);
  ctx.textAlign = "left";

  ctx.fillStyle = "#141416";
  ctx.font = '600 58px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText(title, 96, 246);

  const fx = 96;
  const fy = 304;
  const fw = 832;
  const fh = 584;

  ctx.fillStyle = "#ece8e0";
  ctx.fillRect(fx, fy, fw, fh);

  if (img && img.complete && img.naturalWidth > 0) {
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const frameRatio = fw / fh;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (imgRatio > frameRatio) {
      sw = img.naturalHeight * frameRatio;
    } else {
      sh = img.naturalWidth / frameRatio;
    }
    ctx.drawImage(img, 0, 0, sw, sh, fx, fy, fw, fh);
  }

  ctx.strokeStyle = "rgba(20, 18, 16, 0.16)";
  ctx.lineWidth = 2;
  ctx.strokeRect(fx, fy, fw, fh);

  ctx.fillStyle = "rgba(20, 18, 16, 0.11)";
  ctx.fillRect(96, 956, 832, 2);

  ctx.fillStyle = "#4d4841";
  ctx.font = '400 33px "Jost Variable", Jost, system-ui, sans-serif';
  drawWrapped(ctx, caption, 96, 1028, 824, 50);

  ctx.fillStyle = "#777067";
  ctx.font = '500 26px "Jost Variable", Jost, system-ui, sans-serif';
  ctx.fillText("Shinjiru Guidebook · Visual Evidence", 96, 1296);
  return canvas;
}

function createContactShadowCanvas(): HTMLCanvasElement {
  // Square 512x512 canvas with radius 228 guarantees alpha hits 0 well before all 4 edges (zero hard cutoff!)
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(256, 256, 8, 256, 256, 228);
  grad.addColorStop(0, "rgba(20, 18, 16, 0.28)");
  grad.addColorStop(0.28, "rgba(20, 18, 16, 0.16)");
  grad.addColorStop(0.55, "rgba(20, 18, 16, 0.06)");
  grad.addColorStop(0.8, "rgba(20, 18, 16, 0.015)");
  grad.addColorStop(0.95, "rgba(20, 18, 16, 0)");
  grad.addColorStop(1, "rgba(20, 18, 16, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function createPageEdgeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4efe6";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(92, 82, 68, 0.16)";
  for (let x = 0; x < canvas.width; x += 5) {
    ctx.fillRect(x, 0, 1.5, canvas.height);
  }
  return canvas;
}

/**
 * Builds a high-subdivision double-sided paper sheet deformed via true Forward Kinematics
 * (Blender bone-chain physics): inextensible arc length, progressive inertia lag from spine
 * to fore-edge, bottom-corner peel lead, and resting gull-wing book-gutter arch.
 */
function buildBoneChainPage(frontTex: THREE.CanvasTexture, backTex: THREE.CanvasTexture) {
  const frontGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y);
  const backGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y);

  // Flip back UVs horizontally so flipped left page reads cleanly left-to-right
  const backUv = backGeo.attributes.uv;
  for (let i = 0; i < backUv.count; i++) {
    backUv.setX(i, 1 - backUv.getX(i));
  }
  backUv.needsUpdate = true;

  const frontMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  const backMat = new THREE.MeshStandardMaterial({
    map: backTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.BackSide,
  });

  const group = new THREE.Group();
  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  const backMesh = new THREE.Mesh(backGeo, backMat);
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = true;
  backMesh.castShadow = true;
  backMesh.receiveShadow = true;
  group.add(frontMesh, backMesh);

  const cols = SEG_X + 1;
  const rows = SEG_Y + 1;
  const ds = PAGE_W / SEG_X;

  const updatePose = (turn: number, openAmount: number, leafIndex: number) => {
    const t = THREE.MathUtils.clamp(turn, 0, 1);
    const o = THREE.MathUtils.clamp(openAmount, 0, 1);

    // Subtle physical Z stacking height at the spine so pages never z-fight or clip boards
    const rightZ = 0.025 + (LEAF_COUNT - leafIndex) * 0.018;
    const leftZ = 0.025 + (leafIndex + 1) * 0.018;
    const baseZ = THREE.MathUtils.lerp(rightZ, leftZ, smoothstep(0.15, 0.85, t));

    const fPos = frontGeo.attributes.position as THREE.BufferAttribute;
    const bPos = backGeo.attributes.position as THREE.BufferAttribute;

    // For each horizontal row v (0 = top, 1 = bottom in PlaneGeometry), integrate the 40-bone chain
    for (let row = 0; row < rows; row++) {
      const vTopToBottom = row / SEG_Y; // 0 = top edge, 1 = bottom edge
      const y = (0.5 - vTopToBottom) * PAGE_H;

      let curX = 0;
      let curZ = baseZ;

      for (let col = 0; col < cols; col++) {
        const idx = row * cols + col;
        const u = col / SEG_X; // 0 at spine, 1 at outer fore-edge

        // Compute local bone angle phi (0 = pointing right +X, PI = pointing left -X)
        // 1. Smooth progressive spine-to-edge wave + gentle bottom-corner thumb lift
        // Uses calmRamp (blended linear+smooth) so mid-turn travel stays slow, steady, and never snaps
        const spineLag = 0.28 * Math.pow(u, 1.12);
        const cornerLead = (1 - vTopToBottom) * 0.1 * u;
        const totalSpan = 1 + 0.28 + 0.1;
        const localT = calmRamp(t * totalSpan - spineLag - cornerLead);

        // 2. Resting open gull-wing book-gutter curve on right (phi near 0) and left (phi near PI)
        const gutterLift = 0.34 * Math.exp(-u * 3.8) - 0.09 * u;
        const rightRestPhi = o * gutterLift;
        const leftRestPhi = Math.PI - o * gutterLift;

        // 3. Initial thumb-corner peel lift + sweeping mid-turn Blender C/S paper arch
        const midWave = Math.sin(localT * Math.PI);
        const earlyPeel =
          Math.sin(Math.min(1, t * 3.2) * Math.PI) * (0.28 * u * u) * (0.45 + 0.55 * vTopToBottom);
        const curlBend = midWave * (-0.44 * u + 0.28 * Math.sin(u * Math.PI)) + earlyPeel;

        const phi = THREE.MathUtils.lerp(rightRestPhi, leftRestPhi, localT) + curlBend * o;

        if (col > 0) {
          curX += ds * Math.cos(phi);
          curZ += ds * Math.sin(phi);
        }

        // Tiny normal offset (0.002) between front and back faces to eliminate z-fighting completely
        const nx = -Math.sin(phi) * 0.002;
        const nz = Math.cos(phi) * 0.002;

        fPos.setXYZ(idx, curX + nx, y, curZ + nz);
        bPos.setXYZ(idx, curX - nx, y, curZ - nz);
      }
    }

    fPos.needsUpdate = true;
    bPos.needsUpdate = true;
    frontGeo.computeVertexNormals();
    backGeo.computeVertexNormals();
  };

  return { group, frontGeo, backGeo, frontMat, backMat, updatePose };
}

const AnimatedGuidebook = forwardRef<AnimatedGuidebookHandle, AnimatedGuidebookProps>(
  function AnimatedGuidebook({ theme, onStateChange }, ref) {
    const mountRef = useRef<HTMLDivElement>(null);
    const themeRef = useRef(theme);
    const onStateChangeRef = useRef(onStateChange);
    const apiRef = useRef<AnimatedGuidebookHandle | null>(null);

    useEffect(() => {
      themeRef.current = theme;
    }, [theme]);

    useEffect(() => {
      onStateChangeRef.current = onStateChange;
    }, [onStateChange]);

    useImperativeHandle(ref, () => ({
      goToSpread: (i: number) => apiRef.current?.goToSpread(i),
      next: () => apiRef.current?.next(),
      prev: () => apiRef.current?.prev(),
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const scene = new THREE.Scene();
      const initW = container.clientWidth || 640;
      const initH = container.clientHeight || 440;

      // Telephoto-style low-FOV studio camera (eye-level so typography & figures stay razor-clear)
      const camera = new THREE.PerspectiveCamera(24, initW / initH, 0.1, 100);
      camera.position.set(0, 0.16, 11.2);
      camera.lookAt(0, -0.06, 0);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
      renderer.setSize(initW, initH);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      // NoToneMapping preserves crisp pure ivory paper, true Shinjiru crimson, and razor-sharp dark ink
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4);

      // Calibrated Three.js r155+ PBR lighting (total ~PI irradiance = true crisp white paper + sculpted curved-page shading)
      const hemiLight = new THREE.HemisphereLight(0xffffff, 0xf2eee6, 2.15);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
      keyLight.position.set(2.8, 4.6, 8.6);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 22;
      keyLight.shadow.camera.left = -4.2;
      keyLight.shadow.camera.right = 4.2;
      keyLight.shadow.camera.top = 4.2;
      keyLight.shadow.camera.bottom = -4.2;
      keyLight.shadow.bias = -0.0007;
      keyLight.shadow.radius = 5;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xffffff, 0.28);
      fillLight.position.set(-4.8, 2.2, 6.0);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffffff, 0.25);
      rimLight.position.set(0, 3.8, -5.5);
      scene.add(rimLight);

      // Soft diffused studio contact shadow directly under the book (feathered to 0 alpha on all sides)
      const shadowTex = new THREE.CanvasTexture(createContactShadowCanvas());
      const shadowPlaneMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.3, 0.72), shadowPlaneMat);
      shadowPlane.position.set(0, -1.62, -0.15);
      scene.add(shadowPlane);

      const bookRoot = new THREE.Group();
      scene.add(bookRoot);

      // Clean matte-white archival hardcover materials (ZERO harsh red outer rim!)
      const whiteBoardMat = new THREE.MeshStandardMaterial({
        color: 0xf1ede5,
        roughness: 0.78,
        metalness: 0.01,
      });
      const spineWhiteMat = new THREE.MeshStandardMaterial({
        color: 0xe6e1d6,
        roughness: 0.82,
        metalness: 0.01,
      });

      const frontCoverTex = new THREE.CanvasTexture(createFrontCoverCanvas());
      frontCoverTex.colorSpace = THREE.SRGBColorSpace;
      frontCoverTex.anisotropy = maxAniso;
      const frontCoverOuterMat = new THREE.MeshStandardMaterial({
        map: frontCoverTex,
        roughness: 0.9,
        metalness: 0.0,
      });

      const colophonTex = new THREE.CanvasTexture(createColophonCanvas());
      colophonTex.colorSpace = THREE.SRGBColorSpace;
      colophonTex.anisotropy = maxAniso;
      const colophonMat = new THREE.MeshStandardMaterial({
        map: colophonTex,
        roughness: 0.92,
        metalness: 0.0,
      });

      const baseSpreadTex = new THREE.CanvasTexture(
        createFigureCanvas(
          "FIGURE 3.1",
          "P. 15",
          "Layout Structure",
          "Open Structure to inspect nested page containers and reorder blocks safely.",
        ),
      );
      baseSpreadTex.colorSpace = THREE.SRGBColorSpace;
      baseSpreadTex.anisotropy = maxAniso;
      const baseSpreadMat = new THREE.MeshStandardMaterial({
        map: baseSpreadTex,
        roughness: 0.92,
        metalness: 0.0,
      });

      const edgeTex = new THREE.CanvasTexture(createPageEdgeCanvas());
      edgeTex.colorSpace = THREE.SRGBColorSpace;
      const edgeMat = new THREE.MeshStandardMaterial({
        map: edgeTex,
        roughness: 0.88,
        metalness: 0.0,
      });

      // Clean matte-white archival spine
      const spineGeo = new THREE.BoxGeometry(0.11, COVER_H, 0.14);
      const spineMesh = new THREE.Mesh(spineGeo, spineWhiteMat);
      spineMesh.position.set(0, 0, -0.05);
      spineMesh.castShadow = true;
      spineMesh.receiveShadow = true;
      bookRoot.add(spineMesh);

      // Back Hardcover Board + Base Right Page Block (Spread 4 Right: Layout Structure)
      const backCoverPivot = new THREE.Group();
      backCoverPivot.position.set(0, 0, -0.05);
      const backCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_H, COVER_T);
      backCoverGeo.translate(COVER_W / 2, 0, -COVER_T / 2);
      const backCoverMesh = new THREE.Mesh(backCoverGeo, whiteBoardMat);
      backCoverMesh.castShadow = true;
      backCoverMesh.receiveShadow = true;
      backCoverPivot.add(backCoverMesh);

      // Stacked archival paper block resting on back cover
      const stackGeo = new THREE.BoxGeometry(PAGE_W, PAGE_H, 0.06);
      stackGeo.translate(PAGE_W / 2, 0, 0.03);
      const stackMesh = new THREE.Mesh(stackGeo, [
        edgeMat,
        edgeMat,
        edgeMat,
        edgeMat,
        baseSpreadMat,
        whiteBoardMat,
      ]);
      stackMesh.castShadow = true;
      stackMesh.receiveShadow = true;
      backCoverPivot.add(stackMesh);
      bookRoot.add(backCoverPivot);

      // Front Hardcover Board (Outer: Shinjiru White Cover | Inner: Real Shinjiru Colophon!)
      const frontCoverPivot = new THREE.Group();
      frontCoverPivot.position.set(0, 0, 0.075);
      const frontCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_H, COVER_T);
      frontCoverGeo.translate(COVER_W / 2, 0, COVER_T / 2);
      // Box faces: +x, -x, +y, -y, +z (outer cover), -z (inner colophon page)
      const frontCoverMesh = new THREE.Mesh(frontCoverGeo, [
        whiteBoardMat,
        spineWhiteMat,
        whiteBoardMat,
        whiteBoardMat,
        frontCoverOuterMat,
        colophonMat,
      ]);
      frontCoverMesh.castShadow = true;
      frontCoverMesh.receiveShadow = true;
      frontCoverPivot.add(frontCoverMesh);
      bookRoot.add(frontCoverPivot);

      // Slim Satin Crimson Bookmark Ribbon (gentle organic wave, clean proportion inside frame)
      const ribbonGeo = new THREE.PlaneGeometry(0.11, 0.44, 2, 8);
      ribbonGeo.translate(0, -0.22, 0);
      const ribbonMat = new THREE.MeshStandardMaterial({
        color: 0xc90019,
        roughness: 0.42,
        metalness: 0.06,
        side: THREE.DoubleSide,
      });
      const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbonMesh.position.set(0, -COVER_H / 2 + 0.08, -0.02);
      ribbonMesh.castShadow = true;
      bookRoot.add(ribbonMesh);

      // 3 Forward-Kinematics Curving Leaves (40x10 segments each)
      const tocTex = new THREE.CanvasTexture(createTocCanvas());
      const ch1Tex = new THREE.CanvasTexture(
        createChapterTextCanvas(
          "CHAPTER 01",
          "P. 04",
          "Open the page editor",
          "Begin directly from your published WordPress site without hunting through menus.",
          [
            "Sign in to WordPress admin.",
            "Visit the page you want to edit.",
            "Click Edit with Elementor in the top bar.",
          ],
        ),
      );
      const fig1Tex = new THREE.CanvasTexture(
        createFigureCanvas(
          "FIGURE 1.1",
          "P. 05",
          "Live Admin Bar",
          "Select Edit with Elementor directly from your live WordPress page toolbar.",
        ),
      );
      const ch2Tex = new THREE.CanvasTexture(
        createChapterTextCanvas(
          "CHAPTER 02",
          "P. 08",
          "Edit blocks & visuals",
          "Every sidebar control is captured directly from your client’s active WordPress build.",
          [
            "Open the left Elements panel.",
            "Select any heading, text, or image on canvas.",
            "Preview mobile before clicking Publish.",
          ],
        ),
      );
      const fig2Tex = new THREE.CanvasTexture(
        createFigureCanvas(
          "FIGURE 2.1",
          "P. 09",
          "Elementor Canvas",
          "Click the highlighted Add Elements control to update headings, copy, or media.",
        ),
      );
      const ch3Tex = new THREE.CanvasTexture(
        createChapterTextCanvas(
          "CHAPTER 03",
          "P. 14",
          "Navigate sections cleanly",
          "Keep multi-section pages organized using the Elementor Structure panel.",
          [
            "Open Structure in the top Elementor bar.",
            "Expand any container row to inspect widgets.",
            "Reorder blocks safely without breaking spacing.",
          ],
        ),
      );

      const pageTextures = [tocTex, ch1Tex, fig1Tex, ch2Tex, fig2Tex, ch3Tex];
      pageTextures.forEach((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = maxAniso;
      });

      const leaves = [
        buildBoneChainPage(tocTex, ch1Tex),
        buildBoneChainPage(fig1Tex, ch2Tex),
        buildBoneChainPage(fig2Tex, ch3Tex),
      ];
      leaves.forEach((leaf) => bookRoot.add(leaf.group));

      // Hydrate real high-res Shinjiru cover, logo, and real WordPress screenshots onto textures
      let disposed = false;
      let loadedCoverImg: HTMLImageElement | undefined;
      let loadedLogoImg: HTMLImageElement | undefined;
      let loadedFig1Img: HTMLImageElement | undefined;
      let loadedFig2Img: HTMLImageElement | undefined;
      let loadedFig3Img: HTMLImageElement | undefined;

      const repaintAllTextCanvases = () => {
        if (disposed) return;
        frontCoverTex.image = createFrontCoverCanvas(loadedCoverImg);
        frontCoverTex.needsUpdate = true;
        colophonTex.image = createColophonCanvas(loadedLogoImg);
        colophonTex.needsUpdate = true;
        tocTex.image = createTocCanvas();
        tocTex.needsUpdate = true;
        ch1Tex.image = createChapterTextCanvas(
          "CHAPTER 01",
          "P. 04",
          "Open the page editor",
          "Begin directly from your published WordPress site without hunting through menus.",
          [
            "Sign in to WordPress admin.",
            "Visit the page you want to edit.",
            "Click Edit with Elementor in the top bar.",
          ],
        );
        ch1Tex.needsUpdate = true;
        fig1Tex.image = createFigureCanvas(
          "FIGURE 1.1",
          "P. 05",
          "Live Admin Bar",
          "Select Edit with Elementor directly from your live WordPress page toolbar.",
          loadedFig1Img,
        );
        fig1Tex.needsUpdate = true;
        ch2Tex.image = createChapterTextCanvas(
          "CHAPTER 02",
          "P. 08",
          "Edit blocks & visuals",
          "Every sidebar control is captured directly from your client’s active WordPress build.",
          [
            "Open the left Elements panel.",
            "Select any heading, text, or image on canvas.",
            "Preview mobile before clicking Publish.",
          ],
        );
        ch2Tex.needsUpdate = true;
        fig2Tex.image = createFigureCanvas(
          "FIGURE 2.1",
          "P. 09",
          "Elementor Canvas",
          "Click the highlighted Add Elements control to update headings, copy, or media.",
          loadedFig2Img,
        );
        fig2Tex.needsUpdate = true;
        ch3Tex.image = createChapterTextCanvas(
          "CHAPTER 03",
          "P. 14",
          "Navigate sections cleanly",
          "Keep multi-section pages organized using the Elementor Structure panel.",
          [
            "Open Structure in the top Elementor bar.",
            "Expand any container row to inspect widgets.",
            "Reorder blocks safely without breaking spacing.",
          ],
        );
        ch3Tex.needsUpdate = true;
        baseSpreadTex.image = createFigureCanvas(
          "FIGURE 3.1",
          "P. 15",
          "Layout Structure",
          "Open Structure to inspect nested page containers and reorder blocks safely.",
          loadedFig3Img,
        );
        baseSpreadTex.needsUpdate = true;
      };

      // Repaint crisp Jost Variable typography as soon as web fonts finish loading
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(repaintAllTextCanvases).catch(() => {});
      }

      const loadImg = (src: string, onLoad: (img: HTMLImageElement) => void) => {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (!disposed) onLoad(img);
        };
        img.src = src;
      };

      loadImg("/brand/shinjiru-guidebook-cover.jpg", (img) => {
        loadedCoverImg = img;
        frontCoverTex.image = createFrontCoverCanvas(img);
        frontCoverTex.needsUpdate = true;
      });
      loadImg("/brand/shinjiru-logo.png", (img) => {
        loadedLogoImg = img;
        colophonTex.image = createColophonCanvas(img);
        colophonTex.needsUpdate = true;
      });
      loadImg("/brand/spread-entry.webp", (img) => {
        loadedFig1Img = img;
        fig1Tex.image = createFigureCanvas(
          "FIGURE 1.1",
          "P. 05",
          "Live Admin Bar",
          "Select Edit with Elementor directly from your live WordPress page toolbar.",
          img,
        );
        fig1Tex.needsUpdate = true;
      });
      loadImg("/brand/spread-editor.webp", (img) => {
        loadedFig2Img = img;
        fig2Tex.image = createFigureCanvas(
          "FIGURE 2.1",
          "P. 09",
          "Elementor Canvas",
          "Click the highlighted Add Elements control to update headings, copy, or media.",
          img,
        );
        fig2Tex.needsUpdate = true;
      });
      loadImg("/brand/spread-structure.webp", (img) => {
        loadedFig3Img = img;
        baseSpreadTex.image = createFigureCanvas(
          "FIGURE 3.1",
          "P. 15",
          "Layout Structure",
          "Open Structure to inspect nested page containers and reorder blocks safely.",
          img,
        );
        baseSpreadTex.needsUpdate = true;
      });

      // Kinematic Animation State driven by GSAP (negative rotX tilts the book gently UPWARD toward the viewer!)
      const state = {
        open: reducedMotion ? 1 : 0,
        l0: 0,
        l1: 0,
        l2: 0,
        bookX: reducedMotion ? 0 : -COVER_W * 0.5,
        rotX: reducedMotion ? -0.18 : -0.14,
        rotY: reducedMotion ? 0 : -0.12,
        rotZ: reducedMotion ? 0 : -0.012,
      };

      let currentSpread = reducedMotion ? 1 : 0;
      let userPaused = false;
      let autoTimer: number | null = null;
      let activeTl: gsap.core.Timeline | null = null;

      const emit = (spreadIdx: number) => {
        onStateChangeRef.current?.({
          spread: spreadIdx,
          isOpen: spreadIdx > 0,
        });
      };

      const applyBookPose = () => {
        const o = state.open;
        bookRoot.position.x = state.bookX;
        bookRoot.rotation.set(state.rotX, state.rotY, state.rotZ);

        // Hardcover swings smoothly open to -180deg without intersecting the resting curved pages
        frontCoverPivot.rotation.y = -Math.PI * o;
        frontCoverPivot.position.z = THREE.MathUtils.lerp(0.095, -0.008, smoothstep(0.25, 0.9, o));
        backCoverPivot.rotation.y = 0.018 * o;

        // Keep book spine tucked neatly behind open gutter
        spineMesh.position.z = THREE.MathUtils.lerp(0.015, -0.095, o);

        // Expand soft contact shadow smoothly as the book opens wide
        shadowPlane.scale.x = THREE.MathUtils.lerp(0.62, 1.12, o);

        // Update all 3 40-bone curved pages
        leaves[0].updatePose(state.l0, o, 0);
        leaves[1].updatePose(state.l1, o, 1);
        leaves[2].updatePose(state.l2, o, 2);

        ribbonMesh.visible = o > 0.12;
      };

      const animateToSpread = (target: number, isManual = false) => {
        const clamped = Math.max(0, Math.min(TOTAL_SPREADS - 1, target));
        currentSpread = clamped;

        if (isManual) {
          userPaused = true;
          if (autoTimer !== null) {
            window.clearTimeout(autoTimer);
            autoTimer = null;
          }
        }
        emit(clamped);

        if (activeTl) activeTl.kill();

        const targetOpen = clamped > 0 ? 1 : 0;
        const targetLeaves = [
          clamped >= 2 ? 1 : 0,
          clamped >= 3 ? 1 : 0,
          clamped >= 4 ? 1 : 0,
        ];

        const tl = gsap.timeline({ onUpdate: applyBookPose });

        if (targetOpen === 1 && state.open < 0.95) {
          tl.to(state, {
            open: 1,
            bookX: 0,
            rotX: -0.16,
            rotY: 0,
            rotZ: 0,
            duration: 2.2,
            ease: "power1.inOut",
          });
          targetLeaves.forEach((val, idx) => {
            const key = `l${idx}` as "l0" | "l1" | "l2";
            if (Math.abs(state[key] - val) > 0.01) {
              tl.to(state, { [key]: val, duration: 2.8, ease: "power1.inOut" }, "-=0.4");
            }
          });
        } else if (targetOpen === 0) {
          for (let idx = 2; idx >= 0; idx--) {
            const key = `l${idx}` as "l0" | "l1" | "l2";
            if (state[key] > 0.01) {
              tl.to(state, { [key]: 0, duration: 1.75, ease: "power1.inOut" }, "-=0.85");
            }
          }
          tl.to(
            state,
            {
              open: 0,
              bookX: -COVER_W * 0.5,
              rotX: -0.12,
              rotY: -0.12,
              rotZ: -0.012,
              duration: 1.95,
              ease: "power1.inOut",
            },
            "-=0.45",
          );
        } else {
          const forward = targetLeaves.some((val, idx) => val > state[`l${idx}` as "l0" | "l1" | "l2"]);
          const order = forward ? [0, 1, 2] : [2, 1, 0];
          order.forEach((idx) => {
            const key = `l${idx}` as "l0" | "l1" | "l2";
            if (Math.abs(state[key] - targetLeaves[idx]) > 0.01) {
              tl.to(state, { [key]: targetLeaves[idx], duration: 2.9, ease: "power1.inOut" }, "-=0.6");
            }
          });
        }

        activeTl = tl;
      };

      apiRef.current = {
        goToSpread: (i: number) => animateToSpread(i, true),
        next: () => animateToSpread((currentSpread + 1) % TOTAL_SPREADS, true),
        prev: () => animateToSpread((currentSpread - 1 + TOTAL_SPREADS) % TOTAL_SPREADS, true),
      };

      applyBookPose();
      emit(currentSpread);

      // Auto-choreography: unhurried, smooth page turns so users watch every sheet turn from one page to the next
      const queueNext = (delayMs: number) => {
        if (reducedMotion || userPaused) return;
        autoTimer = window.setTimeout(() => {
          if (disposed || userPaused) return;
          const nextIdx = currentSpread >= TOTAL_SPREADS - 1 ? 0 : currentSpread + 1;
          animateToSpread(nextIdx, false);
          queueNext(nextIdx === 0 ? 4400 : 5600);
        }, delayMs);
      };

      if (!reducedMotion) {
        queueNext(1400);
      }

      // Render Loop (gentle hover poise + organic ribbon sway + smooth Light/Dark lighting)
      let rafId = 0;
      const clock = new THREE.Clock();

      const loop = () => {
        if (disposed) return;
        rafId = window.requestAnimationFrame(loop);
        const t = clock.getElapsedTime();

        if (!reducedMotion) {
          bookRoot.position.y = Math.sin(t * 1.15) * 0.032;
          ribbonMesh.rotation.z = Math.sin(t * 1.45) * 0.055;
          ribbonMesh.rotation.x = Math.cos(t * 1.1) * 0.03;
        }

        const isDark = themeRef.current === "dark";
        keyLight.intensity += ((isDark ? 1.05 : 1.15) - keyLight.intensity) * 0.08;
        hemiLight.intensity += ((isDark ? 1.95 : 2.15) - hemiLight.intensity) * 0.08;
        shadowPlaneMat.opacity += ((isDark ? 0.92 : 0.68) - shadowPlaneMat.opacity) * 0.08;

        renderer.render(scene, camera);
      };
      loop();

      // Exact camera framing accounting for forward +COVER_W Z-swing when cover/pages open 90° toward the camera
      const fitCamera = (w: number, h: number) => {
        const aspect = w / h;
        camera.aspect = aspect;
        const vFovRad = THREE.MathUtils.degToRad(camera.fov);
        const zForHeight = 3.85 / (2 * Math.tan(vFovRad / 2)) + COVER_W;
        const zForWidth = 4.75 / (2 * Math.tan(vFovRad / 2) * aspect) + 0.6;
        camera.position.z = Math.max(zForHeight, zForWidth);
        camera.lookAt(0, -0.06, 0);
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      fitCamera(initW, initH);

      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextW = Math.max(260, Math.round(entry.contentRect.width));
        const nextH = Math.max(220, Math.round(entry.contentRect.height));
        fitCamera(nextW, nextH);
      });
      ro.observe(container);

      return () => {
        disposed = true;
        if (autoTimer !== null) window.clearTimeout(autoTimer);
        if (activeTl) activeTl.kill();
        window.cancelAnimationFrame(rafId);
        ro.disconnect();
        apiRef.current = null;

        [frontCoverTex, colophonTex, baseSpreadTex, edgeTex, shadowTex, ...pageTextures].forEach(
          (tex) => tex.dispose(),
        );
        leaves.forEach((l) => {
          l.frontGeo.dispose();
          l.backGeo.dispose();
          l.frontMat.dispose();
          l.backMat.dispose();
        });
        spineGeo.dispose();
        backCoverGeo.dispose();
        stackGeo.dispose();
        frontCoverGeo.dispose();
        ribbonGeo.dispose();
        shadowPlane.geometry.dispose();
        whiteBoardMat.dispose();
        spineWhiteMat.dispose();
        frontCoverOuterMat.dispose();
        colophonMat.dispose();
        baseSpreadMat.dispose();
        edgeMat.dispose();
        ribbonMat.dispose();
        shadowPlaneMat.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    return (
      <div className="gb3d-scene">
        <div
          ref={mountRef}
          className="gb3d-webgl-mount"
          role="button"
          tabIndex={0}
          aria-label="Interactive 3D Shinjiru Guidebook — click to turn page"
          onClick={() => apiRef.current?.next()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " " || event.key === "ArrowRight") {
              event.preventDefault();
              apiRef.current?.next();
            } else if (event.key === "ArrowLeft") {
              event.preventDefault();
              apiRef.current?.prev();
            }
          }}
        />
      </div>
    );
  },
);

export default AnimatedGuidebook;
