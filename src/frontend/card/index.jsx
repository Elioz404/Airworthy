// jira:issueContext entry: the card on any issue, computed when it opens and again
// when the issue changes in the same view (useSameViewRefresh).
import React, { useState } from "react";
import { Button, Spinner, Stack, Text, useProductContext } from "@forge/react";
import { call, useResolver } from "../shared/useResolver.js";
import { useSameViewRefresh } from "../shared/useSameViewRefresh.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { AsOf, DefectCard, IncomingCard, SupportCard } from "../shared/KnownIssueCard.jsx";
import { OwnIt } from "./OwnIt.jsx";
import { mount } from "../shared/mount.jsx";

const VARIANTS = { defect: DefectCard, support: SupportCard, incoming: IncomingCard };

const MatchReview = ({ options, reload, footer }) => {
  const [choice, select] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const selected = options.find(o => o.defect === choice);
  const confirm = async () => {
    setBusy(true);
    const response = await call("confirmIncoming", { defect: selected.defect });
    if (response.ok) await reload();
    else setError(response.error.code);
    setBusy(false);
  };
  if (busy) return <Spinner size="small" />;
  if (error) return <ErrorState code={error} onRetry={async () => { await reload(); select(null); setError(null); }} />;
  return (
    <Stack space="space.150">
      <Text weight="bold">{selected ? "Confirm known issue" : "Review possible matches"}</Text>
      {selected ? (
        <Stack space="space.100">
          <Text>{selected.defect} · {selected.summary}</Text>
          <Text>Use this defect for support guidance and link it in Jira if needed?</Text>
          <Button appearance="primary" onClick={confirm}>Confirm {selected.defect}</Button>
          <Button appearance="subtle" onClick={() => select(null)}>Cancel</Button>
        </Stack>
      ) : (
        <Stack space="space.150">
          <Text>Check the symptoms before choosing. You can leave this report unmatched.</Text>
          {options.map(o => (
            <Stack key={o.defect} space="space.050">
              <Text>{o.summary}</Text>
              <Button spacing="compact" onClick={() => select(o.defect)}>Review {o.defect}</Button>
            </Stack>
          ))}
          {footer}
        </Stack>
      )}
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();
  const tz = context?.timezone ?? "UTC";
  const { data, error, loading, reload: fetchCard, refresh } = useResolver("getCard");
  const ran = useSameViewRefresh(refresh, { issueId: context?.extension?.issue?.id });
  const reload = () => {
    ran();
    return fetchCard();
  };
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorState code={error} onRetry={reload} />;
  const footer = (
    <AsOf at={data.evaluatedAt} tz={tz}>
      <Button spacing="compact" appearance="subtle" isDisabled={loading} onClick={reload}>
        Check now
      </Button>
    </AsOf>
  );
  if (data.kind === "review") return <MatchReview key={context?.extension?.issue?.id} options={data.options} reload={reload} footer={footer} />;
  const Variant = VARIANTS[data.kind];
  if (!Variant) {
    return (
      <Stack space="space.075">
        <Text>Not a known issue. Use "Ship as a known issue" in the issue menu to make it one.</Text>
        {footer}
      </Stack>
    );
  }
  return <Variant vm={data} tz={tz} footer={footer} onDecided={reload} ownAction={<OwnIt tz={tz} onDone={reload} />} />;
};

mount(App);
