// Two-step action: ask the server for the exact "Will change: ..." preview, then confirm the very
// same plan. Nothing is written before Confirm.
import React, { useState } from "react";
import { Button, ButtonGroup, Stack } from "@forge/react";
import { previewParts } from "../../domain/text/actionLines.js";
import { Parts } from "./Parts.jsx";
import { ErrorState } from "./ErrorState.jsx";
import { TermsPicker, tickedTerms } from "./TermsPicker.jsx";
import { call } from "./useResolver.js";

/**
 * @param {{label, resolver, payload, tz, onDone, appearance?, isDisabled?, keepPreviewTerms?}} props
 *   `payload` is sent with confirm:false, then again with confirm:true. With `keepPreviewTerms`
 *   the person can tick which proposed terms stay in effect, and the preview updates before Confirm.
 */
export const ConfirmStep = ({ label, resolver, payload, tz, onDone, appearance = "default", isDisabled = false, keepPreviewTerms = false }) => {
  const [step, setStep] = useState({ kind: "idle" });
  const ask = async () => {
    setStep({ kind: "busy" });
    const res = await call(resolver, { ...payload, confirm: false });
    setStep(
      res.ok
        ? { kind: "preview", preview: res.data.preview, terms: res.data.terms, ticked: (res.data.terms ?? []).map((_, i) => i) }
        : { kind: "error", code: res.error.code },
    );
  };
  const confirm = async () => {
    const terms = keepPreviewTerms ? tickedTerms(step.terms ?? [], step.ticked ?? []) : step.terms;
    setStep({ kind: "busy" });
    const withTerms = keepPreviewTerms ? { restsOn: terms } : {};
    const res = await call(resolver, { ...payload, ...withTerms, confirm: true });
    if (!res.ok) return setStep({ kind: "error", code: res.error.code });
    setStep({ kind: "idle" });
    onDone(res.data);
  };
  if (step.kind === "preview") {
    const chosen = keepPreviewTerms ? tickedTerms(step.terms ?? [], step.ticked ?? []) : step.terms;
    const preview = keepPreviewTerms ? { ...step.preview, restsOn: chosen } : step.preview;
    return (
      <Stack space="space.075">
        {keepPreviewTerms && step.terms?.length > 0 && (
          <TermsPicker terms={step.terms} ticked={step.ticked} tz={tz} onChange={(ticked) => setStep({ ...step, ticked })} />
        )}
        <Parts parts={previewParts(preview, tz)} weight="medium" />
        <ButtonGroup>
          <Button appearance="primary" isDisabled={keepPreviewTerms && chosen.length === 0} onClick={confirm}>
            Confirm
          </Button>
          <Button appearance="subtle" onClick={() => setStep({ kind: "idle" })}>
            Cancel
          </Button>
        </ButtonGroup>
      </Stack>
    );
  }
  return (
    <Stack space="space.050">
      {step.kind === "error" && <ErrorState code={step.code} />}
      <Button appearance={appearance} isDisabled={isDisabled || step.kind === "busy"} onClick={ask}>
        {label}
      </Button>
    </Stack>
  );
};
