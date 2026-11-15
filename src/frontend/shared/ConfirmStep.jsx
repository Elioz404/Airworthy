// Two-step action: ask the server for the exact "Will change: ..." preview, then confirm the very
// same plan. Nothing is written before Confirm.
import React, { useState } from "react";
import { Button, ButtonGroup, Stack } from "@forge/react";
import { previewParts } from "../../domain/text/actionLines.js";
import { Parts } from "./Parts.jsx";
import { ErrorState } from "./ErrorState.jsx";
import { call } from "./useResolver.js";

/**
 * @param {{label, resolver, payload, tz, onDone, appearance?, isDisabled?, keepPreviewTerms?}} props
 *   `payload` is sent with confirm:false, then again with confirm:true. With `keepPreviewTerms`
 *   the terms the server previewed are sent back, so the write is exactly what was shown.
 */
export const ConfirmStep = ({ label, resolver, payload, tz, onDone, appearance = "default", isDisabled = false, keepPreviewTerms = false }) => {
  const [step, setStep] = useState({ kind: "idle" });
  const ask = async () => {
    setStep({ kind: "busy" });
    const res = await call(resolver, { ...payload, confirm: false });
    setStep(res.ok ? { kind: "preview", preview: res.data.preview, terms: res.data.terms } : { kind: "error", code: res.error.code });
  };
  const confirm = async () => {
    const terms = step.terms;
    setStep({ kind: "busy" });
    const withTerms = keepPreviewTerms ? { restsOn: terms } : {};
    const res = await call(resolver, { ...payload, ...withTerms, confirm: true });
    if (!res.ok) return setStep({ kind: "error", code: res.error.code });
    setStep({ kind: "idle" });
    onDone(res.data);
  };
  if (step.kind === "preview") {
    return (
      <Stack space="space.075">
        <Parts parts={previewParts(step.preview, tz)} weight="medium" />
        <ButtonGroup>
          <Button appearance="primary" onClick={confirm}>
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
