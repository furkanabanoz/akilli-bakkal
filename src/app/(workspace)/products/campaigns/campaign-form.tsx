"use client";

import { useSyncExternalStore, type ReactNode } from "react";

export function CampaignForm({ action, className, children }: {
  action: (form: FormData) => Promise<void>;
  className: string;
  children: ReactNode;
}) {
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);

  return <form action={action} className={className} data-hydrated={ready ? "true" : "false"}>{children}</form>;
}
