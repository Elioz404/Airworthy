// jira:projectPage entry: "Known issues by release" + Setup (SPEC 2.4, 11.2). Subpages are
// Custom UI only, so Setup is a tab on the same page.
import React from "react";
import { Button, Heading, List, ListItem, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, useProductContext } from "@forge/react";
import { moveLogParts, releaseFooterText, releaseListPartialText, releaseRowText } from "../../domain/text/actionLines.js";
import { useResolver } from "../shared/useResolver.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { Parts } from "../shared/Parts.jsx";
import { SimulatedBadge } from "../shared/KnownIssueCard.jsx";
import { Setup } from "./Setup.jsx";
import { mount } from "../shared/mount.jsx";

const ReleaseList = ({ tz }) => {
  const { data, error, loading, reload } = useResolver("getReleaseList");
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorState code={error} onRetry={reload} />;
  return (
    <Stack space="space.150">
      <SimulatedBadge days={data.simulatedDays} />
      {data.rows.length === 0 ? (
        <Text>No known issues yet. Open a bug and use "Ship as a known issue".</Text>
      ) : (
        <List type="unordered">
          {data.rows.map((r) => (
            <ListItem key={r.version}>{releaseRowText(r)}</ListItem>
          ))}
        </List>
      )}
      {data.moves.length > 0 && (
        <Stack space="space.050">
          <Heading as="h3" size="xsmall">
            Fix version moves
          </Heading>
          {data.moves.map((m, i) => (
            <Parts key={i} parts={moveLogParts(m, tz)} size="small" />
          ))}
        </Stack>
      )}
      <Stack space="space.050">
        {data.total > data.shown && (
          <Text size="small" color="color.text.subtlest">
            {releaseListPartialText(data.shown, data.total)}
          </Text>
        )}
        <Text size="small" color="color.text.subtlest">
          {releaseFooterText(data.evaluatedAt, tz)}
        </Text>
        <Button spacing="compact" appearance="subtle" isDisabled={loading} onClick={reload}>
          Check now
        </Button>
      </Stack>
    </Stack>
  );
};

const App = () => {
  const tz = useProductContext()?.timezone ?? "UTC";
  return (
    <Tabs id="known-issues-tabs">
      <TabList>
        <Tab>Known issues by release</Tab>
        <Tab>Setup</Tab>
      </TabList>
      <TabPanel>
        <ReleaseList tz={tz} />
      </TabPanel>
      <TabPanel>
        <Setup />
      </TabPanel>
    </Tabs>
  );
};

mount(App);
