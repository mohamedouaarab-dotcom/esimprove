"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/i18n-provider";
import { CheckIcon } from "@/components/icons";

type Stage =
  | "awaiting_payment"
  | "payment_confirmed"
  | "preparing"
  | "ready"
  | "needs_attention"
  | "payment_failed"
  | "closed";

interface Progress {
  stage: Stage;
  timeline: { paidAt: string | null; deliveredAt: string | null };
  durations: { paymentToDeliveryMs: number | null };
  live: boolean;
}

/**
 * Live order progress: waiting for payment → verifying → payment confirmed →
 * preparing your eSIM → ready. The stage always comes from the server; the
 * "I've paid" button only asks the server to check with the payment provider.
 */
export function OrderProgressTracker({
  orderId,
  token,
  initial,
  canVerifyCard,
}: {
  orderId: string;
  token: string | null;
  initial: Progress;
  canVerifyCard: boolean;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [progress, setProgress] = useState<Progress>(initial);
  const [verifying, setVerifying] = useState(false);
  const [verifyNote, setVerifyNote] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [startedAt] = useState(() => Date.now());
  const lastStage = useRef<Stage>(initial.stage);
  const inFlight = useRef(false);

  const poll = useCallback(
    async (verify: boolean): Promise<Progress | null> => {
      if (inFlight.current) return null;
      inFlight.current = true;
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/progress`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, verify }),
          cache: "no-store",
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { ok: boolean; progress?: Progress };
        if (!data.ok || !data.progress) return null;
        setProgress(data.progress);
        if (data.progress.stage !== lastStage.current) {
          lastStage.current = data.progress.stage;
          // Re-render the server page so the QR code / activation details appear.
          router.refresh();
        }
        return data.progress;
      } catch {
        return null;
      } finally {
        inFlight.current = false;
      }
    },
    [orderId, token, router],
  );

  // Automatic checking: every 2 s for the first 2 minutes, then every 5 s,
  // then every 15 s; stops after 45 minutes or when no longer live.
  useEffect(() => {
    if (!progress.live) return;
    const elapsed = Date.now() - startedAt;
    if (elapsed > 45 * 60_000) return;
    const delay = elapsed < 120_000 ? 2_000 : elapsed < 15 * 60_000 ? 5_000 : 15_000;
    const timer = window.setTimeout(() => {
      void poll(false);
      setNow(Date.now());
    }, delay);
    return () => window.clearTimeout(timer);
  }, [progress, now, poll, startedAt]);

  useEffect(() => {
    if (!progress.live) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(tick);
  }, [progress.live]);

  async function onVerify() {
    setVerifying(true);
    setVerifyNote(null);
    const result = await poll(true);
    setVerifying(false);
    if (!result || result.stage === "awaiting_payment") setVerifyNote(t("progress.notYetConfirmed"));
  }

  const stage = progress.stage;
  const order: Stage[] = ["awaiting_payment", "payment_confirmed", "preparing", "ready"];
  const reached = (s: Stage) => {
    const at = order.indexOf(stage === "needs_attention" ? "preparing" : stage);
    return at >= order.indexOf(s);
  };
  const paidMs = progress.timeline.paidAt ? Date.parse(progress.timeline.paidAt) : null;
  const sincePaidS = paidMs ? Math.max(0, Math.round((now - paidMs) / 1000)) : null;
  const deliveredInS =
    progress.durations.paymentToDeliveryMs !== null ? Math.max(1, Math.round(progress.durations.paymentToDeliveryMs / 1000)) : null;

  if (stage === "payment_failed" || stage === "closed") return null;

  const steps: Array<{ key: string; label: string; done: boolean; current: boolean }> = [
    { key: "wait", label: t("progress.waiting"), done: reached("payment_confirmed"), current: stage === "awaiting_payment" && !verifying },
    { key: "verify", label: t("progress.verifying"), done: reached("payment_confirmed"), current: verifying },
    { key: "paid", label: t("progress.confirmed"), done: reached("payment_confirmed"), current: false },
    { key: "prep", label: t("progress.preparing"), done: reached("ready"), current: stage === "payment_confirmed" || stage === "preparing" },
    { key: "ready", label: t("progress.ready"), done: stage === "ready", current: false },
  ];

  let status: string;
  if (stage === "ready") {
    status = deliveredInS !== null ? t("progress.readyIn", { seconds: deliveredInS }) : t("progress.readyBody");
  } else if (stage === "needs_attention") {
    status = t("progress.attention");
  } else if (stage === "awaiting_payment") {
    status = verifying ? t("progress.verifyingBody") : t("progress.waitingBody");
  } else if (sincePaidS !== null && sincePaidS > 10) {
    status = t("progress.slowSupplier");
  } else {
    status = t("progress.preparingBody");
  }

  return (
    <section className="card order-progress" aria-labelledby="order-progress-title">
      <h2 id="order-progress-title" className="order-progress-title">
        {t("progress.title")}
      </h2>
      <ol className="order-progress-steps">
        {steps.map((step) => (
          <li
            key={step.key}
            className={`order-progress-step${step.done ? " is-done" : ""}${step.current ? " is-current" : ""}`}
            aria-current={step.current ? "step" : undefined}
          >
            <span className="order-progress-dot" aria-hidden="true">
              {step.done ? <CheckIcon /> : null}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
      <p className="order-progress-status" role="status" aria-live="polite">
        {status}
      </p>
      {stage === "awaiting_payment" && canVerifyCard ? (
        <div className="order-progress-actions">
          <button className="button" type="button" onClick={onVerify} disabled={verifying}>
            {verifying ? t("progress.verifyingButton") : t("progress.verifyButton")}
          </button>
          <p className="small muted">{verifyNote ?? t("progress.verifyHint")}</p>
        </div>
      ) : null}
    </section>
  );
}
