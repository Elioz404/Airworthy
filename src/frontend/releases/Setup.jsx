// Setup tab: example project, ship policy, "Advance clock", Teamwork Graph status, "Why the name".
import React, { useState } from "react";
import { Button, ButtonGroup, Heading, Label, Link, Spinner, Stack, Text, Textfield, useProductContext } from "@forge/react";
import {
  advanceStepText,
  CLOCK_HELP_TEXT,
  clockLimitText,
  clockStatusText,
  cleanupConfirmText,
  cleanupResultText,
  exampleKeyTakenText,
  FORBIDDEN_PROJECT_TEXT,
  GRAPH_CONNECT_STEP_TEXT,
  GRAPH_ON_NEXT_TEXT,
  GRAPH_VISIBILITY_TEXT,
  graphPublishingText,
  graphStatusText,
  SETUP_NOT_ADMIN_TEXT,
  SETUP_UNFINISHED_TEXT,
  setupCreatedText,
  setupPreviewText,
  setupProgressText,
} from "../../domain/text/actionLines.js";
import { call, useResolver } from "../shared/useResolver.js";
import { ErrorState } from "../shared/ErrorState.jsx";
import { SimulatedBadge } from "../shared/KnownIssueCard.jsx";

const KEY_TAKEN = "example-key-taken";
const NOT_ADMIN = "not-jira-admin";
const setupErrorText = (error, example) => {
  if (error.reason === KEY_TAKEN) return exampleKeyTakenText(example.keyCandidates);
  if (error.reason === NOT_ADMIN) return SETUP_NOT_ADMIN_TEXT;
  return undefined;
};
// The setup runs in a few phases, one call each; a stray loop never calls more than this.
const MAX_SETUP_CALLS = 8;
const FIRST_PHASE = "project";

const splitList = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);

const ExampleProject = ({ example, onChanged }) => {
  const [step, setStep] = useState({ kind: "idle" });
  // Calls the setup until its last phase is done, showing which phase runs. A failed call
  // leaves the stored progress, so "Continue setup" resumes where it stopped.
  const setUp = async () => {
    let progress = example.progress ?? { step: 0, steps: 4, phase: FIRST_PHASE };
    for (let n = 0; n < MAX_SETUP_CALLS; n++) {
      setStep({ kind: "busy", text: setupProgressText(progress.step, progress.steps, progress.phase) });
      const res = await call("setUpExampleProject", { confirm: true });
      if (!res.ok) {
        setStep({ kind: "error", code: res.error.code, text: setupErrorText(res.error, example) });
        return onChanged();
      }
      if (res.data.done) {
        setStep({ kind: "created", name: res.data.projectName, projectKey: res.data.projectKey });
        return onChanged();
      }
      progress = res.data;
    }
    setStep({ kind: "idle" });
    onChanged();
  };
  const cleanUp = async () => {
    setStep({ kind: "busy", text: null });
    const res = await call("cleanUpExample", {});
    setStep(res.ok ? { kind: "result", text: cleanupResultText(res.data.left) } : { kind: "error", code: res.error.code });
    onChanged();
  };
  if (step.kind === "busy") {
    return (
      <Stack space="space.075">
        <Spinner />
        {step.text && <Text>{step.text}</Text>}
      </Stack>
    );
  }
  const unfinished = example.exists && !example.complete;
  const projectKey = example.projectKey ?? example.key;
  return (
    <Stack space="space.100">
      {step.kind === "error" && <ErrorState code={step.code} text={step.text} />}
      {step.kind === "result" && <Text>{step.text}</Text>}
      {step.kind === "created" && (
        <Stack space="space.050">
          <Text weight="medium">{setupCreatedText(step.name, step.projectKey)}</Text>
          <Link href={`/browse/${step.projectKey}`}>{`Open ${step.projectKey}`}</Link>
        </Stack>
      )}
      {step.kind === "preview" ? (
        <Stack space="space.075">
          <Text weight="medium">{setupPreviewText(example.counts)}</Text>
          <ButtonGroup>
            <Button appearance="primary" onClick={setUp}>
              Confirm
            </Button>
            <Button appearance="subtle" onClick={() => setStep({ kind: "idle" })}>
              Cancel
            </Button>
          </ButtonGroup>
        </Stack>
      ) : step.kind === "cleanup" ? (
        <Stack space="space.075">
          <Text weight="medium">{cleanupConfirmText(projectKey)}</Text>
          <ButtonGroup>
            <Button onClick={cleanUp}>
              Delete permanently
            </Button>
            <Button appearance="subtle" onClick={() => setStep({ kind: "idle" })}>
              Cancel
            </Button>
          </ButtonGroup>
        </Stack>
      ) : example.exists ? (
        <Stack space="space.075">
          {unfinished && <Text>{SETUP_UNFINISHED_TEXT}</Text>}
          <ButtonGroup>
            {unfinished && (
              <Button appearance="primary" onClick={setUp}>
                Continue setup
              </Button>
            )}
            <Button onClick={() => setStep({ kind: "cleanup" })}>Clean up example</Button>
          </ButtonGroup>
        </Stack>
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
