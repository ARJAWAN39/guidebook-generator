"use client";

import { useEffect, useImperativeHandle, useRef, forwardRef } from "react";
import * as THREE from "three";
import gsap from "gsap";

export interface Guidebook3DHandle {
  goToSpread: (index: number) => void;
  next: () => void;
  prev: () => void;
  toggleOpen: () => void;
}

interface Guidebook3DStageProps {
  theme: "light" | "dark";
  onStateChange?: (state: { spread: number; isOpen: boolean; label: string }) => void;
}

export const SPREAD_LABELS = [
  "Shinjiru Cover",
  "Table of Contents",
  "01 · Live Toolbar",
  "02 · Elementor Editor",
  "03 · Layout Structure",
] as const;

const PAGE_W = 2.02;
const PAGE_H = 2.82;
const COVER_W = 2.12;
const COVER_H = 2.94;
const COVER_D = 0.055;
const SPINE_GAP = 0.19;
const PAGE_COUNT = 4;

interface PageSpec {
  front: () => HTMLCanvasElement;
  back: () => HTMLCanvasElement;
  frontImg?: string;
  backImg?: string;
}

function drawPaperBase(ctx: CanvasRenderingContext2D, w: number, h: number, side: "left" | "right") {
  ctx.fillStyle = "#faf7f0";
  ctx.fillRect(0, 0, w, h);

  // Subtle gutter shading near the spine edge
  const gutter =
    side === "right"
      ? ctx.createLinearGradient(0, 0, w * 0.14, 0)
      : ctx.createLinearGradient(w, 0, w * 0.86, 0);
  gutter.addColorStop(0, "rgba(25, 20, 14, 0.11)");
  gutter.addColorStop(0.5, "rgba(25, 20, 14, 0.03)");
  gutter.addColorStop(1, "rgba(25, 20, 14, 0)");
  ctx.fillStyle = gutter;
  ctx.fillRect(0, 0, w, h);

  // Delicate outer margin rule
  ctx.strokeStyle = "rgba(20, 18, 16, 0.07)";
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 52, w - 96, h - 104);
}

function drawWrappedText(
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

function createTocCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 1060;
  const ctx = canvas.getContext("2d")!;
  drawPaperBase(ctx, canvas.width, canvas.height, "right");

  ctx.fillStyle = "#c90019";
  ctx.font = "600 20px Jost, system-ui, sans-serif";
  ctx.fillText("SHINJIRU HANDOVER EDITION", 86, 132);

  ctx.fillStyle = "#171717";
  ctx.font = "600 58px Jost, system-ui, sans-serif";
  ctx.fillText("WordPress", 86, 214);
  ctx.fillText("Guidebook", 86, 278);

  ctx.fillStyle = "#66615a";
  ctx.font = "400 24px Jost, system-ui, sans-serif";
  drawWrappedText(
    ctx,
    "Prepared directly from your live WordPress workspace with verified visual steps.",
    86,
    336,
    560,
    36,
  );

  ctx.fillStyle = "#c90019";
  ctx.fillRect(86, 434, 72, 4);

  ctx.fillStyle = "#171717";
  ctx.font = "600 22px Jost, system-ui, sans-serif";
  ctx.fillText("CONTENTS", 86, 492);

  const chapters = [
    ["01", "Opening the Page Editor", "p. 04"],
    ["02", "Editing Sections & Widgets", "p. 08"],
    ["03", "Navigating Layout Structure", "p. 14"],
    ["04", "Managing Media Library", "p. 20"],
    ["05", "Menus, Users & Settings", "p. 26"],
  ];

  let y = 558;
  chapters.forEach(([num, title, pg]) => {
    ctx.fillStyle = "#c90019";
    ctx.font = "600 22px Jost, system-ui, sans-serif";
    ctx.fillText(num, 86, y);

    ctx.fillStyle = "#171717";
    ctx.font = "500 24px Jost, system-ui, sans-serif";
    ctx.fillText(title, 136, y);

    ctx.fillStyle = "#8a837a";
    ctx.font = "500 20px Jost, system-ui, sans-serif";
    ctx.fillText(pg, 614, y);

    ctx.fillStyle = "rgba(20, 18, 16, 0.08)";
    ctx.fillRect(86, y + 22, 584, 1.5);
    y += 74;
  });

  ctx.fillStyle = "#8a837a";
  ctx.font = "500 18px Jost, system-ui, sans-serif";
  ctx.fillText("Shinjiru Technology Sdn Bhd · Printable A4 Manual", 86, 972);
  return canvas;
}

function createChapterTextCanvas(
  chapterNum: string,
  title: string,
  lead: string,
  steps: string[],
  footerPage: string,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 1060;
  const ctx = canvas.getContext("2d")!;
  drawPaperBase(ctx, canvas.width, canvas.height, "left");

  ctx.fillStyle = "#c90019";
  ctx.font = "600 20px Jost, system-ui, sans-serif";
  ctx.fillText(`CHAPTER ${chapterNum}`, 84, 130);

  ctx.fillStyle = "#171717";
  ctx.font = "600 46px Jost, system-ui, sans-serif";
  let curY = drawWrappedText(ctx, title, 84, 198, 570, 56);

  ctx.fillStyle = "#5c574f";
  ctx.font = "400 23px Jost, system-ui, sans-serif";
  curY = drawWrappedText(ctx, lead, 84, curY + 18, 570, 35);

  ctx.fillStyle = "rgba(20, 18, 16, 0.1)";
  ctx.fillRect(84, curY + 22, 580, 2);

  let stepY = curY + 86;
  steps.forEach((step, idx) => {
    ctx.fillStyle = "#c90019";
    ctx.beginPath();
    ctx.arc(102, stepY - 8, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "600 19px Jost, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(idx + 1), 102, stepY - 1);
    ctx.textAlign = "left";

    ctx.fillStyle = "#1d1b18";
    ctx.font = "500 22px Jost, system-ui, sans-serif";
    stepY = drawWrappedText(ctx, step, 138, stepY, 514, 33) + 28;
  });

  // Read-only callout box
  ctx.fillStyle = "#f2eee6";
  ctx.fillRect(84, 834, 580, 88);
  ctx.fillStyle = "#c90019";
  ctx.fillRect(84, 834, 6, 88);
  ctx.fillStyle = "#171717";
  ctx.font = "600 19px Jost, system-ui, sans-serif";
  ctx.fillText("Verified against live site", 110, 870);
  ctx.fillStyle = "#5c574f";
  ctx.font = "400 18px Jost, system-ui, sans-serif";
  ctx.fillText("Every screenshot matches your client’s active WordPress setup.", 110, 900);

  ctx.fillStyle = "#8a837a";
  ctx.font = "500 18px Jost, system-ui, sans-serif";
  ctx.fillText(footerPage, 84, 976);
  return canvas;
}

function createFigureSpreadCanvas(
  figureTag: string,
  caption: string,
  subcaption: string,
  pageNo: string,
  img?: HTMLImageElement,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 1060;
  const ctx = canvas.getContext("2d")!;
  drawPaperBase(ctx, canvas.width, canvas.height, "right");

  ctx.fillStyle = "#c90019";
  ctx.font = "600 20px Jost, system-ui, sans-serif";
  ctx.fillText(figureTag, 84, 130);

  ctx.fillStyle = "#171717";
  ctx.font = "600 34px Jost, system-ui, sans-serif";
  drawWrappedText(ctx, caption, 84, 182, 590, 44);

  // Screenshot frame
  const fx = 84;
  const fy = 264;
  const fw = 592;
  const fh = 420;

  ctx.fillStyle = "#ece8e0";
  ctx.fillRect(fx, fy, fw, fh);

  if (img && img.complete && img.naturalWidth > 0) {
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const frameRatio = fw / fh;
    let sx = 0;
    let sy = 0;
    let sw = img.naturalWidth;
    let sh = img.naturalHeight;
    if (imgRatio > frameRatio) {
      sw = img.naturalHeight * frameRatio;
    } else {
      sh = img.naturalWidth / frameRatio;
    }
    ctx.drawImage(img, sx, sy, sw, sh, fx, fy, fw, fh);
  }

  ctx.strokeStyle = "rgba(20, 18, 16, 0.14)";
  ctx.lineWidth = 2;
  ctx.strokeRect(fx, fy, fw, fh);

  // Caption & summary below figure
  ctx.fillStyle = "#5c574f";
  ctx.font = "400 22px Jost, system-ui, sans-serif";
  drawWrappedText(ctx, subcaption, 84, 738, 590, 34);

  ctx.fillStyle = "rgba(20, 18, 16, 0.08)";
  ctx.fillRect(84, 868, 592, 1.5);

  ctx.fillStyle = "#8a837a";
  ctx.font = "500 18px Jost, system-ui, sans-serif";
  ctx.fillText("Shinjiru Guidebook · Visual Evidence", 84, 916);
  ctx.fillText(pageNo, 628, 916);
  return canvas;
}

function createColophonCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 760;
  canvas.height = 1060;
  const ctx = canvas.getContext("2d")!;
  drawPaperBase(ctx, canvas.width, canvas.height, "left");

  ctx.fillStyle = "#c90019";
  ctx.fillRect(84, 340, 68, 4);

  ctx.fillStyle = "#171717";
  ctx.font = "600 44px Jost, system-ui, sans-serif";
  ctx.fillText("Handover Ready.", 84, 412);

  ctx.fillStyle = "#5c574f";
  ctx.font = "400 23px Jost, system-ui, sans-serif";
  drawWrappedText(
    ctx,
    "Export this complete handbook as a print-ready A4 PDF or structured Markdown documentation for your client.",
    84,
    472,
    560,
    36,
  );

  ctx.fillStyle = "#8a837a";
  ctx.font = "500 19px Jost, system-ui, sans-serif";
  ctx.fillText("Prepared by Shinjiru Technology Sdn Bhd", 84, 924);
  return canvas;
}

function createFrontCoverCanvas(coverImg?: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 840;
  canvas.height = 1180;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#faf8f4";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
    ctx.drawImage(coverImg, 0, 0, canvas.width, canvas.height);
  } else {
    ctx.strokeStyle = "#c90019";
    ctx.lineWidth = 6;
    ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);
    ctx.fillStyle = "#c90019";
    ctx.font = "600 92px Jost, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("shinjiru", canvas.width / 2, canvas.height / 2 + 24);
    ctx.textAlign = "left";
  }

  // Subtle linen spine crease near left edge
  const crease = ctx.createLinearGradient(0, 0, 52, 0);
  crease.addColorStop(0, "rgba(0, 0, 0, 0.14)");
  crease.addColorStop(0.55, "rgba(0, 0, 0, 0.03)");
  crease.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = crease;
  ctx.fillRect(0, 0, 52, canvas.height);
  return canvas;
}

function createLinenInnerCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 700;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#a80015";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
  ctx.lineWidth = 1;
  for (let y = 0; y < canvas.height; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, "rgba(255,255,255,0.06)");
  grad.addColorStop(1, "rgba(0,0,0,0.22)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function createPageEdgeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f2ece1";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(92, 82, 68, 0.14)";
  for (let x = 0; x < canvas.width; x += 6) {
    ctx.fillRect(x, 0, 1.5, canvas.height);
  }
  return canvas;
}

function buildCurvedPage(
  frontTexture: THREE.CanvasTexture,
  backTexture: THREE.CanvasTexture,
) {
  const segX = 28;
  const segY = 6;
  const frontGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, segX, segY);
  const backGeo = new THREE.PlaneGeometry(PAGE_W, PAGE_H, segX, segY);

  // Shift both planes so left edge sits on spine hinge x = 0
  frontGeo.translate(PAGE_W / 2, 0, 0);
  backGeo.translate(PAGE_W / 2, 0, 0);

  // Flip back UVs horizontally so when rotated ~180deg to the left, text reads cleanly left-to-right
  const backUv = backGeo.attributes.uv;
  for (let i = 0; i < backUv.count; i++) {
    backUv.setX(i, 1 - backUv.getX(i));
  }
  backUv.needsUpdate = true;

  const frontMat = new THREE.MeshStandardMaterial({
    map: frontTexture,
    roughness: 0.86,
    metalness: 0.0,
    side: THREE.FrontSide,
  });
  const backMat = new THREE.MeshStandardMaterial({
    map: backTexture,
    roughness: 0.86,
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

  const basePos = new Float32Array(frontGeo.attributes.position.array);

  const updateCurve = (
    turnProgress: number,
    openAmount: number,
    pageIndex: number,
  ) => {
    const p = THREE.MathUtils.clamp(turnProgress, 0, 1);
    const closedOffsetZ = (PAGE_COUNT - pageIndex) * 0.022;
    const rightOpenAngle = -0.14 * openAmount;
    const leftOpenAngle = (-Math.PI + 0.14) * openAmount;
    const theta = THREE.MathUtils.lerp(rightOpenAngle, leftOpenAngle, p);

    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // Subtle lift during mid-flip so active page clears the stack cleanly
    const flipArc = Math.sin(p * Math.PI);
    const zStackRight = 0.018 + (PAGE_COUNT - 1 - pageIndex) * 0.015;
    const zStackLeft = 0.018 + pageIndex * 0.015;
    const stackLift = THREE.MathUtils.lerp(
      closedOffsetZ * (1 - openAmount) + zStackRight * openAmount,
      zStackLeft * openAmount,
      p,
    );

    const fAttr = frontGeo.attributes.position as THREE.BufferAttribute;
    const bAttr = backGeo.attributes.position as THREE.BufferAttribute;

    for (let i = 0; i < fAttr.count; i++) {
      const bx = basePos[i * 3];
      const by = basePos[i * 3 + 1];
      const u = bx / PAGE_W; // 0 at spine, 1 at outer fore-edge
      const v = (by + PAGE_H / 2) / PAGE_H; // 0 at bottom, 1 at top

      // Gentle book-gutter curve when resting open + graceful paper curl during page flip
      const restArch = Math.sin(u * Math.PI) * 0.12 * openAmount;
      const flipCurl =
        flipArc *
        (0.46 * Math.sin(u * Math.PI) + 0.14 * u * (1 - v));
      const localZ = restArch + flipCurl;

      // Rotate (bx, localZ) around the Y spine hinge
      const rx = bx * cosT + localZ * sinT;
      const rz = -bx * sinT + localZ * cosT + stackLift + flipArc * 0.12;

      // Normal vector for tiny 0.002 front/back offset
      const nx = sinT * 0.0014;
      const nz = cosT * 0.0014;

      fAttr.setXYZ(i, rx + nx, by, rz + nz);
      bAttr.setXYZ(i, rx - nx, by, rz - nz);
    }

    fAttr.needsUpdate = true;
    bAttr.needsUpdate = true;
    frontGeo.computeVertexNormals();
    backGeo.computeVertexNormals();
  };

  return { group, frontMat, backMat, frontGeo, backGeo, updateCurve };
}

const Guidebook3DStage = forwardRef<Guidebook3DHandle, Guidebook3DStageProps>(
  function Guidebook3DStage({ theme, onStateChange }, ref) {
    const mountRef = useRef<HTMLDivElement>(null);
    const themeRef = useRef(theme);
    const onStateChangeRef = useRef(onStateChange);
    const controllerRef = useRef<Guidebook3DHandle | null>(null);

    useEffect(() => {
      themeRef.current = theme;
    }, [theme]);

    useEffect(() => {
      onStateChangeRef.current = onStateChange;
    }, [onStateChange]);

    useImperativeHandle(ref, () => ({
      goToSpread: (index: number) => controllerRef.current?.goToSpread(index),
      next: () => controllerRef.current?.next(),
      prev: () => controllerRef.current?.prev(),
      toggleOpen: () => controllerRef.current?.toggleOpen(),
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      const scene = new THREE.Scene();
      const width = container.clientWidth || 720;
      const height = container.clientHeight || 460;

      const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 100);
      camera.position.set(0, 0.35, 8.6);
      camera.lookAt(0, -0.05, 0);

      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);

      // Studio Lighting
      const hemiLight = new THREE.HemisphereLight(0xfffdf8, 0xd8d0c4, 1.05);
      scene.add(hemiLight);

      const keyLight = new THREE.DirectionalLight(0xfffaf2, 1.55);
      keyLight.position.set(3.8, 6.2, 5.5);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 4.5;
      keyLight.shadow.camera.bottom = -4.5;
      keyLight.shadow.bias = -0.0008;
      keyLight.shadow.radius = 4;
      scene.add(keyLight);

      const fillLight = new THREE.DirectionalLight(0xeef2ff, 0.55);
      fillLight.position.set(-5.2, 2.5, 4.0);
      scene.add(fillLight);

      const rimLight = new THREE.DirectionalLight(0xffe6e9, 0.38);
      rimLight.position.set(0, 3.2, -5.0);
      scene.add(rimLight);

      // Invisible Studio Contact Shadow Plane
      const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.16 });
      const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), shadowPlaneMat);
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.y = -1.86;
      shadowPlane.receiveShadow = true;
      scene.add(shadowPlane);

      // Root Book Group
      const bookRoot = new THREE.Group();
      scene.add(bookRoot);

      // Materials
      const whiteCoverMat = new THREE.MeshStandardMaterial({
        color: 0xf7f4ee,
        roughness: 0.72,
        metalness: 0.02,
      });

      const crimsonClothMat = new THREE.MeshStandardMaterial({
        color: 0xb20016,
        roughness: 0.76,
        metalness: 0.04,
      });

      const innerLinenTex = new THREE.CanvasTexture(createLinenInnerCanvas());
      innerLinenTex.colorSpace = THREE.SRGBColorSpace;
      const innerLinenMat = new THREE.MeshStandardMaterial({
        map: innerLinenTex,
        roughness: 0.85,
        metalness: 0.02,
      });

      const frontCoverCanvas = createFrontCoverCanvas();
      const frontCoverTex = new THREE.CanvasTexture(frontCoverCanvas);
      frontCoverTex.colorSpace = THREE.SRGBColorSpace;
      frontCoverTex.anisotropy = 4;
      const frontCoverOuterMat = new THREE.MeshStandardMaterial({
        map: frontCoverTex,
        roughness: 0.65,
        metalness: 0.02,
      });

      const edgeTex = new THREE.CanvasTexture(createPageEdgeCanvas());
      edgeTex.colorSpace = THREE.SRGBColorSpace;
      const pageBlockMat = new THREE.MeshStandardMaterial({
        map: edgeTex,
        roughness: 0.88,
        metalness: 0.0,
      });

      // Spine Mesh
      const spineGeo = new THREE.BoxGeometry(COVER_D, COVER_H, SPINE_GAP + COVER_D * 1.4);
      const spineMesh = new THREE.Mesh(spineGeo, crimsonClothMat);
      spineMesh.position.set(-COVER_D / 2, 0, 0);
      spineMesh.castShadow = true;
      spineMesh.receiveShadow = true;
      bookRoot.add(spineMesh);

      // Back Cover (hinged at x = 0, z = -SPINE_GAP/2)
      const backCoverPivot = new THREE.Group();
      backCoverPivot.position.set(0, 0, -SPINE_GAP / 2);
      const backCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_H, COVER_D);
      backCoverGeo.translate(COVER_W / 2, 0, -COVER_D / 2);
      // Box faces: +x, -x, +y, -y, +z (inner), -z (outer)
      const backCoverMesh = new THREE.Mesh(backCoverGeo, [
        whiteCoverMat,
        crimsonClothMat,
        whiteCoverMat,
        whiteCoverMat,
        innerLinenMat,
        whiteCoverMat,
      ]);
      backCoverMesh.castShadow = true;
      backCoverMesh.receiveShadow = true;
      backCoverPivot.add(backCoverMesh);

      // Right Paper Stack Block inside back cover
      const rightStackGeo = new THREE.BoxGeometry(PAGE_W - 0.03, PAGE_H - 0.02, 0.08);
      rightStackGeo.translate((PAGE_W - 0.03) / 2, 0, 0.04);
      const rightStackMesh = new THREE.Mesh(rightStackGeo, pageBlockMat);
      rightStackMesh.castShadow = true;
      rightStackMesh.receiveShadow = true;
      backCoverPivot.add(rightStackMesh);
      bookRoot.add(backCoverPivot);

      // Front Cover (hinged at x = 0, z = +SPINE_GAP/2)
      const frontCoverPivot = new THREE.Group();
      frontCoverPivot.position.set(0, 0, SPINE_GAP / 2);
      const frontCoverGeo = new THREE.BoxGeometry(COVER_W, COVER_H, COVER_D);
      frontCoverGeo.translate(COVER_W / 2, 0, COVER_D / 2);
      // Box faces: +x, -x, +y, -y, +z (outer cover!), -z (inner crimson endpaper!)
      const frontCoverMesh = new THREE.Mesh(frontCoverGeo, [
        whiteCoverMat,
        crimsonClothMat,
        whiteCoverMat,
        whiteCoverMat,
        frontCoverOuterMat,
        innerLinenMat,
      ]);
      frontCoverMesh.castShadow = true;
      frontCoverMesh.receiveShadow = true;
      frontCoverPivot.add(frontCoverMesh);
      bookRoot.add(frontCoverPivot);

      // Satin Crimson Ribbon Bookmark hanging below spine
      const ribbonGeo = new THREE.PlaneGeometry(0.11, 0.72, 2, 8);
      ribbonGeo.translate(0, -0.36, 0);
      const ribbonMat = new THREE.MeshStandardMaterial({
        color: 0xc90019,
        roughness: 0.42,
        metalness: 0.08,
        side: THREE.DoubleSide,
      });
      const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
      ribbonMesh.position.set(0.02, -COVER_H / 2 + 0.08, 0.02);
      ribbonMesh.castShadow = true;
      bookRoot.add(ribbonMesh);

      // Build the 4 Interactive Turning Pages
      const pageSpecs: PageSpec[] = [
        {
          front: () => createTocCanvas(),
          back: () =>
            createChapterTextCanvas(
              "01",
              "Open the live page editor",
              "Guidebook starts directly from the client’s published WordPress frontend toolbar.",
              [
                "Sign in to WordPress with your editor or admin account.",
                "Open any live page you want to update on the website.",
                "Select Edit with Elementor in the top admin bar to launch the canvas.",
              ],
              "04 · Shinjiru Guidebook",
            ),
        },
        {
          front: () =>
            createFigureSpreadCanvas(
              "FIGURE 1.1 · LIVE TOOLBAR",
              "Launch Elementor from the page",
              "The verified toolbar highlight points your client straight to the exact edit button on their active theme.",
              "05",
            ),
          frontImg: "/brand/spread-entry.webp",
          back: () =>
            createChapterTextCanvas(
              "02",
              "Edit headings, blocks & visuals",
              "Every control in the Elementor sidebar is documented against your actual page setup.",
              [
                "Click the + Add Elements control in the top-left editor bar.",
                "Select any heading, paragraph, or image widget directly on canvas.",
                "Review responsive views before clicking Publish to save changes.",
              ],
              "08 · Shinjiru Guidebook",
            ),
        },
        {
          front: () =>
            createFigureSpreadCanvas(
              "FIGURE 2.1 · ELEMENTOR EDITOR",
              "Add and update page elements",
              "Numbered callouts highlight the real Elementor controls without overwhelming non-technical clients.",
              "09",
            ),
          frontImg: "/brand/spread-editor.webp",
          back: () =>
            createChapterTextCanvas(
              "03",
              "Navigate sections with Structure",
              "Complex multi-section pages stay easy to manage using the Elementor Structure panel.",
              [
                "Open the Structure icon in the top-right Elementor toolbar.",
                "Expand any container row to jump straight to nested widgets.",
                "Rename or reorder blocks safely without breaking page spacing.",
              ],
              "14 · Shinjiru Guidebook",
            ),
        },
        {
          front: () =>
            createFigureSpreadCanvas(
              "FIGURE 3.1 · LAYOUT STRUCTURE",
              "Inspect nested containers cleanly",
              "Your client sees their real page containers mapped clearly alongside concise visual instructions.",
              "15",
            ),
          frontImg: "/brand/spread-structure.webp",
          back: () => createColophonCanvas(),
        },
      ];

      const texturesToDispose: THREE.Texture[] = [innerLinenTex, frontCoverTex, edgeTex];
      const pages = pageSpecs.map((spec) => {
        const fTex = new THREE.CanvasTexture(spec.front());
        fTex.colorSpace = THREE.SRGBColorSpace;
        fTex.anisotropy = 4;
        const bTex = new THREE.CanvasTexture(spec.back());
        bTex.colorSpace = THREE.SRGBColorSpace;
        bTex.anisotropy = 4;
        texturesToDispose.push(fTex, bTex);
        const page = buildCurvedPage(fTex, bTex);
        bookRoot.add(page.group);
        return { ...page, fTex, bTex };
      });

      // Async hydrate real high-res Shinjiru cover & real WordPress screenshots onto the canvases
      let disposed = false;
      const loadImg = (src: string, onLoad: (img: HTMLImageElement) => void) => {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (!disposed) onLoad(img);
        };
        img.src = src;
      };

      loadImg("/brand/shinjiru-guidebook-cover.jpg", (img) => {
        const updated = createFrontCoverCanvas(img);
        frontCoverTex.image = updated;
        frontCoverTex.needsUpdate = true;
      });

      const figureMeta = [
        {
          pageIdx: 1,
          src: "/brand/spread-entry.webp",
          tag: "FIGURE 1.1 · LIVE TOOLBAR",
          caption: "Launch Elementor from the page",
          sub: "The verified toolbar highlight points your client straight to the exact edit button on their active theme.",
          pg: "05",
        },
        {
          pageIdx: 2,
          src: "/brand/spread-editor.webp",
          tag: "FIGURE 2.1 · ELEMENTOR EDITOR",
          caption: "Add and update page elements",
          sub: "Numbered callouts highlight the real Elementor controls without overwhelming non-technical clients.",
          pg: "09",
        },
        {
          pageIdx: 3,
          src: "/brand/spread-structure.webp",
          tag: "FIGURE 3.1 · LAYOUT STRUCTURE",
          caption: "Inspect nested containers cleanly",
          sub: "Your client sees their real page containers mapped clearly alongside concise visual instructions.",
          pg: "15",
        },
      ];

      figureMeta.forEach((meta) => {
        loadImg(meta.src, (img) => {
          const updated = createFigureSpreadCanvas(meta.tag, meta.caption, meta.sub, meta.pg, img);
          pages[meta.pageIdx].fTex.image = updated;
          pages[meta.pageIdx].fTex.needsUpdate = true;
        });
      });

      // Kinematic Animation State (driven smoothly by GSAP!)
      const state = {
        open: reducedMotion ? 1 : 0,
        p0: 0,
        p1: 0,
        p2: 0,
        p3: 0,
        bookX: reducedMotion ? 0 : -COVER_W * 0.44,
        bookY: -0.08,
        rotX: reducedMotion ? 0.24 : 0.16,
        rotY: reducedMotion ? 0 : -0.34,
        rotZ: reducedMotion ? 0 : -0.03,
      };

      let currentSpread = reducedMotion ? 1 : 0; // 0 = closed cover, 1 = TOC, 2 = Entry, 3 = Editor, 4 = Structure
      let userInteracted = false;
      let autoTimer: number | null = null;
      let activeTween: gsap.core.Timeline | null = null;

      const emitState = (spreadIdx: number) => {
        onStateChangeRef.current?.({
          spread: spreadIdx,
          isOpen: spreadIdx > 0,
          label: SPREAD_LABELS[spreadIdx] ?? SPREAD_LABELS[0],
        });
      };

      const applyBookTransform = () => {
        const open = state.open;
        bookRoot.position.set(state.bookX, state.bookY, 0);
        bookRoot.rotation.set(state.rotX, state.rotY, state.rotZ);

        // Front cover opens cleanly to left (-172deg), back cover relaxes softly (-8deg)
        frontCoverPivot.rotation.y = (-Math.PI + 0.14) * open;
        backCoverPivot.rotation.y = -0.14 * open;

        // Spine moves cleanly behind the gutter when open
        spineMesh.position.z = -0.04 * open;

        const turns = [state.p0, state.p1, state.p2, state.p3];
        pages.forEach((page, i) => {
          page.updateCurve(turns[i], open, i);
        });
      };

      const animateToSpread = (targetSpread: number, isManual = false) => {
        const clamped = Math.max(0, Math.min(SPREAD_LABELS.length - 1, targetSpread));
        currentSpread = clamped;
        if (isManual) {
          userInteracted = true;
          if (autoTimer !== null) {
            window.clearTimeout(autoTimer);
            autoTimer = null;
          }
        }
        emitState(clamped);

        if (activeTween) activeTween.kill();

        const shouldBeOpen = clamped > 0;
        const targetP = [
          clamped >= 2 ? 1 : 0,
          clamped >= 3 ? 1 : 0,
          clamped >= 4 ? 1 : 0,
          0,
        ];

        const tl = gsap.timeline({
          defaults: { ease: "power3.inOut" },
          onUpdate: applyBookTransform,
        });

        if (shouldBeOpen && state.open < 0.95) {
          // Open hardcover smoothly first, then turn any target pages
          tl.to(state, {
            open: 1,
            bookX: 0,
            bookY: -0.05,
            rotX: 0.24,
            rotY: 0,
            rotZ: 0,
            duration: 1.25,
          });
          targetP.forEach((val, idx) => {
            const key = `p${idx}` as "p0" | "p1" | "p2" | "p3";
            if (Math.abs(state[key] - val) > 0.01) {
              tl.to(state, { [key]: val, duration: 0.85, ease: "power2.inOut" }, "-=0.35");
            }
          });
        } else if (!shouldBeOpen) {
          // Close turned pages in reverse order, then close hardcover
          for (let idx = PAGE_COUNT - 1; idx >= 0; idx--) {
            const key = `p${idx}` as "p0" | "p1" | "p2" | "p3";
            if (state[key] > 0.01) {
              tl.to(state, { [key]: 0, duration: 0.55, ease: "power2.inOut" }, "-=0.32");
            }
          }
          tl.to(
            state,
            {
              open: 0,
              bookX: -COVER_W * 0.44,
              bookY: -0.08,
              rotX: 0.16,
              rotY: -0.34,
              rotZ: -0.03,
              duration: 1.05,
            },
            "-=0.2",
          );
        } else {
          // Already open — smoothly turn pages to target spread
          const isForward = targetP.some((v, i) => v > state[`p${i}` as "p0" | "p1" | "p2" | "p3"]);
          const order = isForward ? [0, 1, 2, 3] : [3, 2, 1, 0];
          order.forEach((idx) => {
            const key = `p${idx}` as "p0" | "p1" | "p2" | "p3";
            if (Math.abs(state[key] - targetP[idx]) > 0.01) {
              tl.to(state, { [key]: targetP[idx], duration: 0.92, ease: "power2.inOut" }, "-=0.52");
            }
          });
        }

        activeTween = tl;
      };

      controllerRef.current = {
        goToSpread: (index: number) => animateToSpread(index, true),
        next: () => animateToSpread((currentSpread + 1) % SPREAD_LABELS.length, true),
        prev: () =>
          animateToSpread(
            (currentSpread - 1 + SPREAD_LABELS.length) % SPREAD_LABELS.length,
            true,
          ),
        toggleOpen: () => animateToSpread(currentSpread === 0 ? 1 : 0, true),
      };

      // Initial render pose
      applyBookTransform();
      emitState(currentSpread);

      // Auto-choreography: smoothly opens after 1.1s and turns calmly through real spreads
      const scheduleAutoAdvance = (delayMs: number) => {
        if (reducedMotion || userInteracted) return;
        autoTimer = window.setTimeout(() => {
          if (disposed || userInteracted) return;
          const nextIdx = currentSpread >= SPREAD_LABELS.length - 1 ? 1 : currentSpread + 1;
          animateToSpread(nextIdx, false);
          scheduleAutoAdvance(nextIdx === 1 ? 3600 : 3800);
        }, delayMs);
      };

      if (!reducedMotion) {
        scheduleAutoAdvance(1150);
      }

      // Render Loop (calm studio breathing + gentle ribbon sway + smooth light/dark lighting adapt)
      let rafId = 0;
      const clock = new THREE.Clock();

      const renderLoop = () => {
        if (disposed) return;
        rafId = window.requestAnimationFrame(renderLoop);
        const t = clock.getElapsedTime();

        if (!reducedMotion) {
          // Very gentle floating hover poise (calm, zero jitter)
          bookRoot.position.y = state.bookY + Math.sin(t * 1.15) * 0.032;
          ribbonMesh.rotation.z = Math.sin(t * 1.6) * 0.055;
          ribbonMesh.rotation.x = Math.cos(t * 1.2) * 0.03;
        }

        // Adapt studio lights seamlessly for Light vs Dark mode
        const isDark = themeRef.current === "dark";
        const targetKey = isDark ? 1.38 : 1.58;
        const targetHemi = isDark ? 0.72 : 1.08;
        const targetShadowOpacity = isDark ? 0.42 : 0.16;
        keyLight.intensity += (targetKey - keyLight.intensity) * 0.08;
        hemiLight.intensity += (targetHemi - hemiLight.intensity) * 0.08;
        shadowPlaneMat.opacity += (targetShadowOpacity - shadowPlaneMat.opacity) * 0.08;

        renderer.render(scene, camera);
      };
      renderLoop();

      // Responsive ResizeObserver
      const resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const nextW = Math.max(240, Math.round(entry.contentRect.width));
        const nextH = Math.max(220, Math.round(entry.contentRect.height));
        camera.aspect = nextW / nextH;
        // Pull camera slightly further back on narrow mobile viewports so full open book fits cleanly
        camera.position.z = nextW < 520 ? 10.6 : nextW < 760 ? 9.4 : 8.2;
        camera.updateProjectionMatrix();
        renderer.setSize(nextW, nextH);
      });
      resizeObserver.observe(container);

      return () => {
        disposed = true;
        if (autoTimer !== null) window.clearTimeout(autoTimer);
        if (activeTween) activeTween.kill();
        window.cancelAnimationFrame(rafId);
        resizeObserver.disconnect();
        controllerRef.current = null;

        texturesToDispose.forEach((tex) => tex.dispose());
        pages.forEach((p) => {
          p.frontGeo.dispose();
          p.backGeo.dispose();
          p.frontMat.dispose();
          p.backMat.dispose();
        });
        spineGeo.dispose();
        backCoverGeo.dispose();
        frontCoverGeo.dispose();
        rightStackGeo.dispose();
        ribbonGeo.dispose();
        shadowPlane.geometry.dispose();
        whiteCoverMat.dispose();
        crimsonClothMat.dispose();
        innerLinenMat.dispose();
        frontCoverOuterMat.dispose();
        pageBlockMat.dispose();
        ribbonMat.dispose();
        shadowPlaneMat.dispose();
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      };
    }, []);

    return (
      <div
        ref={mountRef}
        className="mon-canvas-mount"
        role="button"
        tabIndex={0}
        aria-label="Interactive 3D Shinjiru Guidebook — click to turn page"
        onClick={() => controllerRef.current?.next()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            controllerRef.current?.next();
          } else if (event.key === "ArrowRight") {
            controllerRef.current?.next();
          } else if (event.key === "ArrowLeft") {
            controllerRef.current?.prev();
          }
        }}
      />
    );
  },
);

export default Guidebook3DStage;
