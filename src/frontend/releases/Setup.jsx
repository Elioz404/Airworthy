// Setup tab: example project, ship policy, "Advance clock", Teamwork Graph status, "Why the name"
// (SPEC 8.5, 11).
import React, { useState } from "react";
import { Button, ButtonGroup, Heading, Label, Spinner, Stack, Text, Textfield, useProductContext } from "@forge/react";
import {
  advanceStepText,
  CLOCK_HELP_TEXT,
  clockLimitText,
  clockStatusText,
  cleanupResultText,
  exampleKeyTakenText,
  FORBIDDEN_PROJECT_TEXT,
  GRAPH_CONNECT_STEP_TEXT,
  GRAPH_ON_NEXT_TEXT,
  GRAPH_VISIBILITY_TEXT,
  graphPublishingText,
  graphStatusText,
  setupPreviewText,
} from "../../domain/text/actionLines.js";
import { call, useResolver } from "../shared/useResolver.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { SimulatedBadge } from "../shared/KnownIssueCard.jsx";

const KEY_TAKEN = "example-key-taken";
const setupErrorText = (error, example) => (error.reason === KEY_TAKEN ? exampleKeyTakenText(example.key) : undefined);

const splitList = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);

const ExampleProject = ({ example, onChanged }) => {
  const [step, setStep] = useState({ kind: "idle" });
  const run = async (name, payload, done) => {
    setStep({ kind: "busy" });
    const res = await call(name, payload);
    if (!res.ok) return setStep({ kind: "error", code: res.error.code, text: setupErrorText(res.error, example) });
    setStep(done(res.data));
    onChanged();
  };
  if (step.kind === "busy") return <Spinner />;
  return (
    <Stack space="space.100">
      {step.kind === "error" && <ErrorState code={step.code} text={step.text} />}
      {step.kind === "result" && <Text>{step.text}</Text>}
      {step.kind === "preview" ? (
        <Stack space="space.075">
          <Text weight="medium">{setupPreviewText(example.counts)}</Text>
          <ButtonGroup>
            <Button appearance="primary" onClick={() => run("setUpExampleProject", { confirm: true }, () => ({ kind: "idle" }))}>
              Confirm
            </Button>
            <Button appearance="subtle" onClick={() => setStep({ kind: "idle" })}>
              Cancel
            </Button>
          </ButtonGroup>
        </Stack>
      ) : example.exists ? (
        <Button onClick={() => run("cleanUpExample", {}, (d) => ({ kind: "result", text: cleanupResultText(d.left) }))}>Clean up example</Button>
      ) : (
        <Button appearance="primary" onClick={() => setStep({ kind: "preview" })}>
          Set up example project
        </Button>
      )}
    </Stack>
  );
};

const Policy = ({ policy, onSaved }) => {
  const [labels, setLabels] = useState(policy.labels.join(", "));
  const [components, setComponents] = useState(policy.components.join(", "));
  const [state, setState] = useState({ busy: false, error: null, saved: false });
  const save = async () => {
    setState({ busy: true, error: null, saved: false });
    const res = await call("savePolicy", { labels: splitList(labels), components: splitList(components) });
    setState({ busy: false, error: res.ok ? null : res.error.code, saved: res.ok });
    if (res.ok) onSaved();
  };
  return (
    <Stack space="space.100">
      <Text>Labels and components that can't be shipped as a known issue in this project.</Text>
      <Label labelFor="policy-labels">Labels (comma separated)</Label>
      <Textfield id="policy-labels" value={labels} onChange={(e) => setLabels(e.target.value)} />
      <Label labelFor="policy-components">Components (comma separated)</Label>
      <Textfield id="policy-components" value={components} onChange={(e) => setComponents(e.target.value)} />
      {state.error && <ErrorState code={state.error} />}
      {state.saved && <Text size="small">Saved.</Text>}
      <Button isDisabled={state.busy} onClick={save}>
        Save policy
      </Button>
    </Stack>
  );
};

const CLOCK_LIMIT = "simulated-limit";
const clockErrorText = (error, clock) =>
  error.code === "FORBIDDEN" ? FORBIDDEN_PROJECT_TEXT : error.reason === CLOCK_LIMIT ? clockLimitText(clock.maxDays) : undefined;

// "Advance clock": evaluation of this project only moves forward; Reset goes back to real time.
// The clock is kept per project, so the status line names the project it applies to.
const AdvanceClock = ({ clock, onChanged }) => {
  const projectKey = useProductContext()?.extension?.project?.key ?? null;
  const [state, setState] = useState({ busy: false, error: null });
  const change = async (payload) => {
    setState({ busy: true, error: null });
    const res = await call("advanceClock", payload);
    setState({ busy: false, error: res.ok ? null : res.error });
    if (res.ok) onChanged();
  };
  const days = clock.simulatedDays;
  return (
    <Stack space="space.100">
      <SimulatedBadge days={days} />
      <Text>{CLOCK_HELP_TEXT}</Text>
      <Text weight="medium">{clockStatusText(days, projectKey)}</Text>
      {state.error && <ErrorState code={state.error.code} text={clockErrorText(state.error, clock)} />}
      <ButtonGroup>
        {clock.steps.map((step) => (
          <Button key={step} isDisabled={state.busy || days + step > clock.maxDays} onClick={() => change({ advanceDays: step })}>
            {advanceStepText(step)}
          </Button>
        ))}
        <Button appearance="subtle" isDisabled={state.busy || days === 0} onClick={() => change({ reset: true })}>
          Reset
        </Button>
      </ButtonGroup>
    </Stack>
  );
};

// Teamwork Graph (layer 2): the connection is made by an organization admin; whether this
// project is written to it is chosen here (Administer project, off by default).
const TeamworkGraph = ({ graph, onChanged }) => {
  const connected = graph?.connected === true;
  const publishing = graph?.publishing === true;
  const [state, setState] = useState({ busy: false, error: null, turnedOn: false });
  const change = async (publish) => {
    setState({ busy: true, error: null, turnedOn: false });
    const res = await call("saveGraphPublishing", { publish });
    setState({ busy: false, error: res.ok ? null : res.error, turnedOn: res.ok && publish });
    if (res.ok) onChanged();
  };
  return (
    <Stack space="space.075">
      <Text weight="medium">{graphStatusText(connected)}</Text>
      {!connected && <Text>{GRAPH_CONNECT_STEP_TEXT}</Text>}
      <Text>{graphPublishingText(publishing)}</Text>
      {state.turnedOn && connected && <Text size="small">{GRAPH_ON_NEXT_TEXT}</Text>}
      {state.error && <ErrorState code={state.error.code} text={state.error.code === "FORBIDDEN" ? FORBIDDEN_PROJECT_TEXT : undefined} />}
      <Button isDisabled={state.busy} onClick={() => change(!publishing)}>
        {publishing ? "Stop writing this project" : "Write this project"}
      </Button>
      <Text size="small">{GRAPH_VISIBILITY_TEXT}</Text>
    </Stack>
  );
};

export const Setup = () => {
  const { data, error, loading, reload } = useResolver("getSetup");
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorState code={error} onRetry={reload} />;
  return (
    <Stack space="space.200">
      <Heading as="h3" size="small">
        Example project
      </Heading>
      <ExampleProject example={data.example} onChanged={reload} />
      <Heading as="h3" size="small">
        Policy
      </Heading>
      <Policy policy={data.policy} onSaved={reload} />
      <Heading as="h3" size="small">
        Advance clock
      </Heading>
      <AdvanceClock clock={data.clock} onChanged={reload} />
      <Heading as="h3" size="small">
        Teamwork Graph
      </Heading>
      <TeamworkGraph graph={data.graph} onChanged={reload} />
      <Heading as="h3" size="small">
        Why the name
      </Heading>
      <Text>
        An aircraft can fly with a known defect when the defect is written down, has an owner and stays inside agreed
        limits. Airworthy brings that habit to software releases: ship with known issues, never with unmanaged ones. It
        watches the agreement in Jira, not whether the workaround works.
      </Text>
    </Stack>
  );
};
