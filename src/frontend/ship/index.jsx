// jira:issueAction entry, rendered by Jira in a modal: "Ship as a known issue" (SPEC 8.5).
import React, { useState } from "react";
import { Button, ButtonGroup, Heading, Label, Select, Spinner, Stack, Text, TextArea, useProductContext } from "@forge/react";
import { view } from "@forge/bridge";
import { LIMITS } from "../../domain/constants.js";
import { POLICY_BLOCKED_TEXT } from "../../domain/text/actionLines.js";
import { call, useResolver } from "../shared/useResolver.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { TermsPicker, tickedTerms } from "../shared/TermsPicker.jsx";
import { AsOf, DefectCard } from "../shared/KnownIssueCard.jsx";
import { mount } from "../shared/mount.jsx";

const Close = ({ label = "Close" }) => (
  <Button appearance="subtle" onClick={() => view.close()}>
    {label}
  </Button>
);

function unavailableReason(p) {
  if (p.blocked) return POLICY_BLOCKED_TEXT;
  if (!p.isBug || p.done) return "Only an open bug can be shipped as a known issue.";
  if (p.hasOpenCard) return "This issue is already a known issue.";
  return null;
}

const ShipForm = ({ proposal, tz, onShipped }) => {
  const [ticked, setTicked] = useState(proposal.restsOn.map((_, i) => i));
  const [release, setRelease] = useState(proposal.releases[0] ?? null);
  const [note, setNote] = useState("");
  const [state, setState] = useState({ busy: false, error: null });
  const options = proposal.versions.map((v) => ({ label: v.name, value: v.name }));
  const chosen = tickedTerms(proposal.restsOn, ticked);
  const ship = async () => {
    setState({ busy: true, error: null });
    const res = await call("shipAsKnownIssue", { restsOn: chosen, releases: [release], customerNote: note });
    if (!res.ok) return setState({ busy: false, error: res.error.code });
    onShipped(res.data);
  };
  return (
    <Stack space="space.150">
      <Text>Rests on</Text>
      <TermsPicker terms={proposal.restsOn} ticked={ticked} onChange={setTicked} tz={tz} />
      <Label labelFor="release">Known issue in</Label>
      <Select
        inputId="release"
        options={options}
        value={options.find((o) => o.value === release) ?? null}
        onChange={(o) => setRelease(o?.value ?? null)}
      />
      <Label labelFor="note">Tell customers (optional)</Label>
      <TextArea id="note" value={note} maxLength={LIMITS.MAX_NOTE_LENGTH} onChange={(e) => setNote(e.target.value)} />
      {state.error && <ErrorState code={state.error} />}
      <ButtonGroup>
        <Close label="Cancel" />
        <Button appearance="primary" isDisabled={state.busy || chosen.length === 0 || !release} onClick={ship}>
          Ship as a known issue
        </Button>
      </ButtonGroup>
    </Stack>
  );
};

const App = () => {
  const tz = useProductContext()?.timezone ?? "UTC";
  const { data, error, loading, reload } = useResolver("getProposedTerms");
  const [shipped, setShipped] = useState(null);
  const body = () => {
    if (loading && !data) return <Spinner />;
    if (error) return <ErrorState code={error} onRetry={reload} />;
    if (shipped) {
      return (
        <Stack space="space.150">
          <DefectCard vm={shipped} tz={tz} footer={<AsOf at={shipped.evaluatedAt} tz={tz} />} onDecided={() => {}} />
          <Close />
        </Stack>
      );
    }
    const reason = unavailableReason(data);
    if (reason) {
      return (
        <Stack space="space.150">
          <Text>{reason}</Text>
          <Close />
        </Stack>
      );
    }
    return <ShipForm proposal={data} tz={tz} onShipped={setShipped} />;
  };
  return (
    <Stack space="space.200">
      <Heading as="h2" size="medium">
        Ship as a known issue
      </Heading>
      {body()}
    </Stack>
  );
};

mount(App);
