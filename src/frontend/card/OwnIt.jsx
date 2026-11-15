// "Own it" on a NO_OWNER card (SPEC 9): tick the proposed terms, preview, confirm.
import React, { useState } from "react";
import { Button, Spinner, Stack } from "@forge/react";
import { call } from "../shared/useResolver.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { ConfirmStep } from "../shared/ConfirmStep.jsx";
import { TermsPicker, tickedTerms } from "../shared/TermsPicker.jsx";

export const OwnIt = ({ tz, onDone }) => {
  const [proposal, setProposal] = useState({ kind: "closed" });
  const open = async () => {
    setProposal({ kind: "loading" });
    const res = await call("getProposedTerms");
    setProposal(
      res.ok ? { kind: "open", terms: res.data.restsOn, ticked: res.data.restsOn.map((_, i) => i) } : { kind: "error", code: res.error.code },
    );
  };
  if (proposal.kind === "closed") return <Button onClick={open}>Own it</Button>;
  if (proposal.kind === "loading") return <Spinner size="small" />;
  if (proposal.kind === "error") return <ErrorState code={proposal.code} onRetry={open} />;
  const chosen = tickedTerms(proposal.terms, proposal.ticked);
  return (
    <Stack space="space.075">
      <TermsPicker terms={proposal.terms} ticked={proposal.ticked} tz={tz} onChange={(ticked) => setProposal({ ...proposal, ticked })} />
      <ConfirmStep
        label="Own it"
        appearance="primary"
        resolver="ownIt"
        payload={{ restsOn: chosen }}
        isDisabled={chosen.length === 0}
        tz={tz}
        onDone={onDone}
      />
    </Stack>
  );
};
