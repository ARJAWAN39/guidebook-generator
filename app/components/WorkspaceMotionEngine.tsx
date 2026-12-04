"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";

export default function WorkspaceMotionEngine() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ctx = gsap.context(() => {
      const earTitle = document.querySelector<HTMLElement>(".sc-ear-title");
      if (earTitle) {
        gsap.fromTo(
          earTitle,
          { y: 6, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.32, ease: "power3.out", clearProps: "transform,opacity" },
        );
      }

      const sections = document.querySelectorAll<HTMLElement>(
        ".sc-vitals-ribbon, .sc-bento-stage, .sc-lib-toolbar, .sc-lib-stage, .sc-team-toolbar, .sc-team-split, .sc-team-create-wrap, .sc-flow-section, .sc-timeline-dock, .sc-subpage-intro, .dash-content-flow > *, .scan-stage-inner > *",
      );
      if (sections.length > 0) {
        gsap.fromTo(
          sections,
          { y: 10, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.38,
            stagger: 0.045,
            ease: "power3.out",
            clearProps: "transform,opacity",
          },
        );
      }
    });

    return () => ctx.revert();
  }, [pathname]);

  return null;
}
