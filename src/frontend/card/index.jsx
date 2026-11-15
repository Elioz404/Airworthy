// jira:issueContext entry: the card on any issue, computed when it opens (SPEC 10.1) and again
// when the issue changes in the same view (useSameViewRefresh).
import React from "react";
import { Button, Spinner, Stack, Text, useProductContext } from "@forge/react";
import { useResolver } from "../shared/useResolver.js";
import { useSameViewRefresh } from "../shared/useSameViewRefresh.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { AsOf, DefectCard, IncomingCard, SupportCard } from "../shared/KnownIssueCard.jsx";
import { OwnIt } from "./OwnIt.jsx";
import { mount } from "../shared/mount.jsx";

const VARIANTS = { defect: DefectCard, support: SupportCard, incoming: IncomingCard };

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
