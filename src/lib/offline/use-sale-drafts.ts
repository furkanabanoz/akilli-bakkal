"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getOfflineDb } from "./db";
import { createOfflineScope, getScopeKey } from "./scope";
import { isEmptyDraft, newSaleDraft, type DraftContent, type DraftWorkspace, type SaleDraft } from "./sale-drafts";
import type { OnlineCheckoutArgs } from "./online-checkout";

export function useSaleDrafts(storeId: string, userId: string) {
  const [workspace, setWorkspace] = useState<DraftWorkspace | null>(null);
  const [error, setError] = useState("");
  const current = useRef<DraftWorkspace | null>(null);
  const pending = useRef<Promise<void>>(Promise.resolve());
  const failed = useRef(false);
  const savedRevision = useRef<number | null>(null);
  useEffect(() => {
    function warnBeforeClose(event: BeforeUnloadEvent) {
      if (current.current && current.current.revision !== savedRevision.current) {
        event.preventDefault(); event.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", warnBeforeClose);
    return () => window.removeEventListener("beforeunload", warnBeforeClose);
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
    const db = getOfflineDb();
    const scope = createOfflineScope(storeId, userId);
    return db.transaction("rw", [db.saleDrafts, db.operations, db.onlineCheckouts], async () => {
      let document = await db.saleDrafts.get(getScopeKey(scope));
      const savedDocument = JSON.stringify(document);
      if (!document) {
        const draft = newSaleDraft();
        document = { ...scope, revision: 0, activeId: draft.id, drafts: [draft] };
      }
      let online = await db.onlineCheckouts.get([storeId, userId]);
      const onlineId = online?.args[0];
      if (online && !document.drafts.some((draft) => draft.operationId === onlineId)) {
        const draft = newSaleDraft(document.drafts.length + 1);
        const args = online.args;
        document.drafts.push({ ...draft, name: "Doğrulanacak satış", items: args[1],
          paymentMethod: args[2], discountInput: args[4] ?? "0", cashReceivedInput: args[5] ?? "",
          customer: args[3] ? { id: args[3], name: "Seçili müşteri" } : null,
          operationId: args[0], attempt: { fingerprint: "RECOVERY", idempotencyKey: args[0] },
          channel: "ONLINE", status: "UNCERTAIN", checkoutArgs: args,
        });
      }
      const restored: SaleDraft[] = [];
      for (const draft of document.drafts) {
        // A crash after queue commit must never turn a completed offline sale back into a draft.
        const operation = await db.operations.get(draft.operationId);
        if (operation?.storeId === storeId && operation.userId === userId && operation.deviceId === scope.deviceId) continue;
        if (draft.status === "SUBMITTING" || draft.status === "UNCERTAIN") {
          if (draft.channel === "ONLINE" && draft.checkoutArgs) {
            draft.status = "UNCERTAIN";
            if (!online) {
              online = { storeId, userId, args: draft.checkoutArgs, owner: null, leaseUntil: 0 };
              await db.onlineCheckouts.put(online);
            }
          } else draft.status = "EDITING";
        }
        restored.push(draft);
      }
      if (!restored.length) restored.push(newSaleDraft());
      document.drafts = restored;
      if (!restored.some((draft) => draft.id === document!.activeId)) document.activeId = restored[0].id;
      if (JSON.stringify(document) !== savedDocument) {
        document.revision += 1;
        await db.saleDrafts.put(document);
      }
      return document;
    });
    }).then((document) => {
      if (active) { current.current = document; savedRevision.current = document.revision; setWorkspace(document); }
    }).catch(() => { if (active) setError("Sepetler yüklenemedi. Yerel depolamayı kontrol edin."); });
    return () => { active = false; };
  }, [storeId, userId]);

  const change = useCallback((mutate: (document: DraftWorkspace) => void) => {
    if (!current.current || failed.current) return;
    const previous = current.current;
    const next = structuredClone(previous);
    mutate(next);
    if (JSON.stringify(previous) === JSON.stringify(next)) return;
    next.revision += 1;
    current.current = next;
    setWorkspace(next);
    pending.current = pending.current.then(async () => {
      if (failed.current) throw new Error("DRAFT_SAVE_FAILED");
      const db = getOfflineDb();
      await db.transaction("rw", db.saleDrafts, async () => {
        const saved = await db.saleDrafts.get(getScopeKey(next));
        if (saved?.revision !== previous.revision) throw new Error("DRAFT_CONCURRENT_CHANGE");
        await db.saleDrafts.put(next);
      });
      savedRevision.current = next.revision;
    }).catch(() => {
      failed.current = true;
      setError("Sepet kaydedilemedi veya başka sekmede değişti. Satış göndermeyin; bu ekranı açık tutun.");
    });
  }, []);

  const flush = useCallback(async () => {
    await pending.current;
    if (failed.current || !current.current) throw new Error("Sepet kalıcı olarak kaydedilemedi.");
  }, []);
  const updateContent = useCallback((id: string, content: DraftContent) => {
    change((doc) => {
      const draft = doc.drafts.find((item) => item.id === id);
      if (!draft) return;
      const matches = Object.entries(content).every(([key, value]) =>
        JSON.stringify(draft[key as keyof DraftContent]) === JSON.stringify(value));
      if (!matches) Object.assign(draft, content, { updatedAt: new Date().toISOString() });
    });
  }, [change]);

  const select = useCallback((id: string) => {
    change((doc) => {
      if (doc.drafts.some((draft) => draft.status === "SUBMITTING")) return;
      const next = doc.drafts.find((draft) => draft.id === id);
      if (!next) return;
      const previous = doc.drafts.find((draft) => draft.id === doc.activeId);
      if (previous?.status === "EDITING" && previous.items.length) previous.status = "HELD";
      if (next.status === "HELD") next.status = "EDITING";
      doc.activeId = id;
    });
  }, [change]);

  const add = useCallback((hold = false) => {
    change((doc) => {
      if (doc.drafts.some((draft) => draft.status === "SUBMITTING")) return;
      const active = doc.drafts.find((draft) => draft.id === doc.activeId)!;
      const empty = doc.drafts.find(isEmptyDraft);
      if (!empty && doc.drafts.length >= 10) return;
      if ((hold || empty?.id !== active.id) && active.items.length && active.status === "EDITING") active.status = "HELD";
      if (empty) doc.activeId = empty.id;
      else {
        const draft = newSaleDraft(Math.max(0, ...doc.drafts.map((d) => Number(d.name.match(/^Satış (\d+)$/)?.[1]) || 0)) + 1);
        doc.drafts.push(draft); doc.activeId = draft.id;
      }
    });
  }, [change]);

  const remove = useCallback(async (id: string, completed = false) => {
    change((doc) => {
      const draft = doc.drafts.find((item) => item.id === id);
      if (!draft || (!completed && ["SUBMITTING", "UNCERTAIN"].includes(draft.status))) return;
      doc.drafts = doc.drafts.filter((item) => item.id !== id);
      if (!doc.drafts.length) doc.drafts.push(newSaleDraft());
      if (doc.activeId === id) doc.activeId = doc.drafts[0].id;
      const active = doc.drafts.find((item) => item.id === doc.activeId)!;
      if (active.status === "HELD") active.status = "EDITING";
    });
    await flush();
  }, [change, flush]);

  const stage = useCallback(async (id: string, attempt: NonNullable<SaleDraft["attempt"]>, channel: "ONLINE" | "OFFLINE", args?: OnlineCheckoutArgs) => {
    change((doc) => {
      const draft = doc.drafts.find((item) => item.id === id);
      if (!draft) throw new Error("Sepet bulunamadı.");
      Object.assign(draft, { operationId: attempt.idempotencyKey, attempt, channel, checkoutArgs: args, status: "SUBMITTING" });
    });
    await flush();
  }, [change, flush]);
  const settle = useCallback((id: string, uncertain: boolean) => {
    change((doc) => {
      const draft = doc.drafts.find((item) => item.id === id);
      if (draft) draft.status = uncertain ? "UNCERTAIN" : "EDITING";
    });
  }, [change]);
  const annotate = useCallback((id: string, values: { name?: string; note?: string }) => {
    change((doc) => {
      const draft = doc.drafts.find((item) => item.id === id);
      if (draft && !["SUBMITTING", "UNCERTAIN"].includes(draft.status)) Object.assign(draft, values, { updatedAt: new Date().toISOString() });
    });
  }, [change]);

  const canNavigate = useCallback(() => !current.current?.drafts.some((draft) => draft.status === "SUBMITTING"), []);
  return { workspace, error, updateContent, select, add, remove, stage, settle, annotate, flush, canNavigate };
}
