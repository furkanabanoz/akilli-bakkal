"use client";

import { useEffect, useRef, type ReactNode } from "react";

export default function AssistantDisclosure({ id, title, initialOpen, className, children }: {
  id: string;
  title: string;
  initialOpen: boolean;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const reveal = () => {
      const target = document.getElementById(window.location.hash.slice(1));
      const panel = ref.current;
      if (panel && target && panel.contains(target)) {
        panel.open = true;
        target.scrollIntoView({ block: "start" });
      }
    };
    const click = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest("a[href]");
      if (anchor?.getAttribute("href") === `#${id}` && ref.current) ref.current.open = true;
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    document.addEventListener("click", click);
    return () => {
      window.removeEventListener("hashchange", reveal);
      document.removeEventListener("click", click);
    };
  }, [id, initialOpen]);
  return <details ref={ref} id={id} open={initialOpen} className={className}>
    <summary className="min-h-11 cursor-pointer py-2 text-base font-semibold">{title}</summary>
    <div className="min-w-0 space-y-4 border-t border-border pt-4">{children}</div>
  </details>;
}
