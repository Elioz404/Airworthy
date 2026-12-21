// The one card component: defect, support and incoming variants from view models.
// Amber = needs a decision, grey = closed, dashed = no owner yet, red only for errors. While the
// project's clock is moved forward ("Advance clock") every card opens with the SIMULATED badge.
import React from "react";
import { Box, Inline, Link, Lozenge, Stack, Text, xcss } from "@forge/react";
import { STATES } from "../../domain/constants.js";
import {
  asOfText,
  fixedOutcomeParts,
  headerText,
  incomingHeaderText,
  incomingLineParts,
  ownerParts,
  ownersParts,
  reasonParts,
  restsOnText,
  seenInText,
  SUPPORT_FOOTER,
  supportHeaderText,
  supportItemText,
} from "../../domain/text/cardLines.js";
import { RECOMPUTED_TEXT, simulatedBadgeText } from "../../domain/text/actionLines.js";
import { Parts } from "./Parts.jsx";
import { DecisionBar } from "./DecisionBar.jsx";

// State tokens for the header line: amber for a decision, red only for CHECKING.
const HEADER_COLOR = {
  [STATES.NEEDS_DECISION]: "color.text.warning",
  [STATES.CHECKING]: "color.text.danger",
  [STATES.FIXED]: "color.text.subtlest",
  [STATES.WITHDRAWN]: "color.text.subtlest",
};

const frame = (dashed) =>
  xcss({
    padding: "space.150",
    borderRadius: "radius.medium",
    borderWidth: "border.width",
    borderStyle: dashed ? "dashed" : "solid",
    borderColor: "color.border",
  });

const Subtle = ({ children }) => (
  <Text size="small" color="color.text.subtlest">
    {children}
  </Text>
);

/** Shown whenever `days` > 0; renders nothing on the real clock. */
export const SimulatedBadge = ({ days }) =>
  days > 0 ? (
    <Inline>
      <Lozenge appearance="moved" isBold>
        {simulatedBadgeText(days)}
      </Lozenge>
    </Inline>
  ) : null;

export const CardFrame = ({ state, simulatedDays, children }) => (
  <Box xcss={frame(state === STATES.NO_OWNER)}>
    <Stack space="space.075">
      <SimulatedBadge days={simulatedDays} />
      {children}
    </Stack>
  </Box>
);

export const DefectCard = ({ vm, tz, footer, ownAction, onDecided }) => {
  const closed = vm.state === STATES.FIXED || vm.state === STATES.WITHDRAWN;
  return (
    <CardFrame state={vm.state} simulatedDays={vm.simulatedDays}>
      <Text weight="bold" color={HEADER_COLOR[vm.state]}>
        {headerText(vm, tz)}
      </Text>
      {vm.recomputed && <Subtle>{RECOMPUTED_TEXT}</Subtle>}
      {vm.state === STATES.FIXED ? <Parts parts={fixedOutcomeParts(vm)} /> : <Parts parts={ownerParts(vm)} />}
      {vm.canOwn && ownAction}
      {vm.restsOn.length > 0 && !closed && <Text>Rests on: {restsOnText(vm.restsOn, tz)}</Text>}
      {vm.customerNote && !closed && <Text>Tell customers: {vm.customerNote}</Text>}
      {seenInText(vm.incomingCount) && vm.state !== STATES.FIXED && <Text>{seenInText(vm.incomingCount)}</Text>}
      {vm.reasons.map((r, i) => (
        <Parts key={i} parts={reasonParts(r, tz)} />
      ))}
      {vm.decisions && <DecisionBar options={vm.decisions} tz={tz} onDone={onDecided} />}
      {footer}
    </CardFrame>
  );
};

export const SupportCard = ({ vm, tz, footer }) => (
  <CardFrame state={STATES.HOLDING} simulatedDays={vm.simulatedDays}>
    <Text weight="bold">{supportHeaderText(vm)}</Text>
    {vm.items?.length > 0 && (
      <Inline space="space.150" shouldWrap>
        {vm.items.map((item) => (
          <Link key={item.defect} href={`/browse/${item.defect}`}>
            {supportItemText(item, tz)}
          </Link>
        ))}
      </Inline>
    )}
    {vm.owners.length > 0 && <Parts parts={ownersParts(vm.owners)} />}
    <Text>{SUPPORT_FOOTER}</Text>
    {footer}
  </CardFrame>
);

export const IncomingCard = ({ vm, tz, footer }) => (
  <CardFrame state={vm.state} simulatedDays={vm.simulatedDays}>
    <Text weight="bold">{incomingHeaderText(vm)}</Text>
    <Parts parts={incomingLineParts(vm, tz)} color={HEADER_COLOR[vm.state]} />
    {footer}
  </CardFrame>
);

export const AsOf = ({ at, tz, children }) => (
  <Inline space="space.100" alignBlock="center">
    <Subtle>{asOfText(at, tz)}</Subtle>
    {children}
  </Inline>
);
