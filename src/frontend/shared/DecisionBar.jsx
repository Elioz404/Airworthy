// The three decision buttons (SPEC 9). Each opens a confirm step with the exact preview.
import React from "react";
import { Inline, Stack, Text } from "@forge/react";
import { ACTIONS } from "../../domain/constants.js";
import { bringForwardDisabledText } from "../../domain/text/actionLines.js";
import { ConfirmStep } from "./ConfirmStep.jsx";

export const DecisionBar = ({ options, tz, onDone }) => {
  const { bringForward } = options;
  return (
    <Stack space="space.075">
      <Inline space="space.100" shouldWrap>
        {bringForward.shown && (
          <ConfirmStep
            label="Bring the fix forward"
            resolver="decide"
            payload={{ action: ACTIONS.BRING_FORWARD }}
            isDisabled={Boolean(bringForward.disabled)}
            appearance="primary"
            tz={tz}
            onDone={onDone}
          />
        )}
        <ConfirmStep
          label="Keep, with new terms"
          resolver="decide"
          payload={{ action: ACTIONS.KEEP }}
          keepPreviewTerms
          tz={tz}
          onDone={onDone}
        />
        <ConfirmStep label="Withdraw it" resolver="decide" payload={{ action: ACTIONS.WITHDRAW }} tz={tz} onDone={onDone} />
      </Inline>
      {bringForward.disabled && (
        <Text size="small" color="color.text.subtlest">
          {bringForwardDisabledText(bringForward.version)}
        </Text>
      )}
    </Stack>
  );
};
